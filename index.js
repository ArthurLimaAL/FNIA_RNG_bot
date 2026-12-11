require('dotenv').config();

const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const {
  BONUS_LUCK,
  LUCKY_INTERVAL,
  RARITY_CONFIGS,
  TRADE_OFFERS,
  countLuckyRolls,
  depositTradeCopies,
  getAvailableRarities,
  getCatalogView,
  getRarityTradeValues,
  getSummonView,
  getSummonableItem,
  getTradeView,
  loadAnimatronics,
  loadCosmetics,
  loadInfoImage,
  purchaseCosmetic,
  redeemTradeOffer,
  rollForUser,
  roundLuck,
} = require('./rng');

const REROLL_BUTTON_ID = 'rng_reroll';
const LISTA_RARITY_PREFIX = 'lista_rarity';
const LISTA_FILTER_PREFIX = 'lista_filter';
const LISTA_NAV_PREFIX = 'lista_nav';
const LISTA_PAGE_PREFIX = 'lista_page';
const SUMMON_RARITY_PREFIX = 'summon_rarity';
const SUMMON_NAV_PREFIX = 'summon_nav';
const SUMMON_PAGE_PREFIX = 'summon_page';
const SUMMON_CAST_PREFIX = 'summon_cast';
const TRADE_ITEM_PREFIX = 'trade_item';
const TRADE_QTY_PREFIX = 'trade_qty';
const TRADE_BUY_PREFIX = 'trade_buy';
const TRADE_COSMETIC_PREFIX = 'trade_cosmetic';
const ABOUT_NAV_PREFIX = 'sobre_nav';

const LUCKY_EMBED_COLOR = 0xf1c40f;
const LIST_EMBED_COLOR = 0x5865f2;
const SUMMON_PICKER_COLOR = 0x9b59b6;
const TRADE_EMBED_COLOR = 0x1abc9c;
const ABOUT_EMBED_COLOR = 0x4b7bec;

const FILTER_LABELS = {
  all: 'Disponíveis',
  owned: 'Possuídas',
  missing: 'Faltam coletar',
};

const RARITY_BUTTON_STYLES = {
  Comum: ButtonStyle.Secondary,
  Incomum: ButtonStyle.Success,
  Raro: ButtonStyle.Primary,
};

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Erro: DISCORD_TOKEN não encontrado no arquivo .env.');
  process.exit(1);
}

const animatronicsPool = loadAnimatronics();
if (animatronicsPool.length === 0) {
  console.error('Erro: Nenhuma animatronic encontrada na pasta FNIA_Icons.');
  process.exit(1);
}

const cosmeticsPool = loadCosmetics();
if (cosmeticsPool.length === 0) {
  console.warn('Aviso: Nenhum cosmético encontrado em FNIA_Icons/Cosmetic.');
}

const infoImage = loadInfoImage();
if (!infoImage) {
  console.warn('Aviso: Nenhuma imagem encontrada em FNIA_Icons/Icon_Info.');
}

const userRollCounts = new Map();
const userCollections = new Map();
const userTradePoints = new Map();
const userLuckyRolls = new Map();
const userCosmetics = new Map();

const poolIndexById = new Map(animatronicsPool.map((item, index) => [item.id, index]));

const rollCommand = new SlashCommandBuilder()
  .setName('roll')
  .setDescription('Sorteia uma animatronic disponível!');

const listCommand = new SlashCommandBuilder()
  .setName('lista')
  .setDescription('Mostra as animatronics disponíveis, as que você possui e as que faltam.');

const summonCommand = new SlashCommandBuilder()
  .setName('summon')
  .setDescription('Abre uma interface para navegar por raridades e exibir uma animatronic sua!');

const tradeCommand = new SlashCommandBuilder()
  .setName('trade')
  .setDescription('Troca cópias repetidas por Lucky Rolls garantidos com multiplicador.');

const aboutCommand = new SlashCommandBuilder()
  .setName('sobre')
  .setDescription('Explica o que é o FNIA RNG e como funcionam as raridades, o Lucky e as trocas.');

const commandsPayload = [
  rollCommand.toJSON(),
  listCommand.toJSON(),
  summonCommand.toJSON(),
  tradeCommand.toJSON(),
  aboutCommand.toJSON(),
];

/**
 * Monta o texto do rodapé indicando o progresso até o próximo giro 2x Lucky.
 */
function buildRollFooter(username, result) {
  const progress = `Giro ${result.cyclePosition}/${result.cycleLength}`;

  if (result.usedLuckyRoll) {
    return `Rolado por ${username} • ${progress} • 🍀 Lucky Roll de troca ${result.luck}x consumido`;
  }

  if (result.isLuckyRoll) {
    return `Rolado por ${username} • ${progress} (2x Lucky!) • Próximo volta para 1x`;
  }

  if (result.nextIsLucky) {
    return `Rolado por ${username} • ${progress} • Próximo giro terá 2x Lucky!`;
  }

  return `Rolado por ${username} • ${progress} • ${result.luck}x Lucky`;
}

/**
 * Descreve a origem do multiplicador de Lucky aplicado no giro.
 * Ex.: "2.6x (2x do 10º giro + 0.6x de cosméticos)"
 */
function formatRollLuckValue(result) {
  const cosmeticLuck = result.cosmeticLuck ?? 0;
  const sources = [];

  if (result.usedLuckyRoll || result.isLuckyRoll) {
    const sourceLuck = roundLuck(result.luck - cosmeticLuck);
    sources.push(
      result.usedLuckyRoll ? `${sourceLuck}x Lucky Roll de troca` : `${sourceLuck}x do 10º giro`
    );
  } else {
    sources.push('1x base');
  }

  if (cosmeticLuck > 0) {
    sources.push(`${cosmeticLuck}x de cosméticos`);
  }

  return sources.length > 1 ? `${result.luck}x (${sources.join(' + ')})` : `${result.luck}x`;
}

/**
 * Monta a resposta (embed + anexo + botão) para um sorteio.
 */
function buildRollResponse(user) {
  const result = rollForUser(
    user.id,
    animatronicsPool,
    userRollCounts,
    Math.random,
    userCollections,
    userLuckyRolls,
    cosmeticsPool,
    userCosmetics
  );
  const attachment = new AttachmentBuilder(result.filePath, {
    name: result.attachmentName,
  });

  const collectionStatus = result.isNewDiscovery
    ? '✨ **Nova na sua coleção!**'
    : `📦 Na coleção: **${result.collectionCount}x**`;

  // O destaque amarelo com estrela é reservado a eventos de sorte (10º giro ou Lucky Roll de troca).
  // O bônus permanente dos cosméticos não altera a cor da raridade.
  const isBoosted = result.isLuckyRoll || result.usedLuckyRoll;
  const guardedLuckyRolls = countLuckyRolls(userLuckyRolls, user.id);
  const footerText = buildRollFooter(user.username, result);

  const embed = new EmbedBuilder()
    .setTitle(isBoosted ? `✨ 🎲 ${result.name}` : `🎲 ${result.name}`)
    .setDescription(collectionStatus)
    .setColor(isBoosted ? LUCKY_EMBED_COLOR : result.color)
    .addFields(
      { name: 'Raridade', value: result.rarity, inline: true },
      { name: 'Chance', value: `1 em ${result.oneIn} (${result.chancePercent}%)`, inline: true },
      {
        name: '🍀 Lucky',
        value: formatRollLuckValue(result),
        inline: true,
      }
    )
    .setImage(`attachment://${result.attachmentName}`)
    .setFooter({
      text:
        guardedLuckyRolls > 0
          ? `${footerText} • 🍀 ${guardedLuckyRolls} Lucky Roll(s) guardado(s)`
          : footerText,
    })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(REROLL_BUTTON_ID)
      .setLabel('Rolar novamente')
      .setEmoji('🎲')
      .setStyle(ButtonStyle.Primary)
  );

  return {
    embeds: [embed],
    files: [attachment],
    components: [row],
  };
}

/**
 * Gera uma barra visual simples de progresso de coleção.
 */
function buildProgressBar(owned, total, length = 10) {
  if (total <= 0) {
    return '░'.repeat(length);
  }
  const filled = Math.round((owned / total) * length);
  return `${'█'.repeat(filled)}${'░'.repeat(length - filled)}`;
}

/**
 * Formata a lista de itens visíveis na página mantendo o mistério (apenas nome e raridade).
 */
function formatCatalogLines(view) {
  if (view.items.length === 0) {
    if (view.filter === 'owned') {
      return '*Você ainda não possui nenhuma animatronic nesta raridade. Use `/roll` para começar!*';
    }
    if (view.filter === 'missing') {
      return '*Parabéns! Você já coletou todas as animatronics desta raridade!*';
    }
    return '*Nenhuma animatronic disponível nesta raridade.*';
  }

  return view.items
    .map((item) => {
      if (item.owned) {
        const countTag = item.count > 1 ? ` *(x${item.count})*` : '';
        return `✅ **${item.name}** — \`${item.rarity}\`${countTag}`;
      }
      return `🔒 **${item.name}** — \`${item.rarity}\` *(Falta coletar)*`;
    })
    .join('\n');
}

/**
 * Monta o menu de seleção de raridades compartilhado entre /lista e /summon.
 */
function buildRaritySelectRow(customId, selectedRarity, allOptionDescription, raritySummaries, formatDesc) {
  const options = [
    new StringSelectMenuOptionBuilder()
      .setLabel('Todas as raridades')
      .setDescription(allOptionDescription)
      .setValue('all')
      .setDefault(selectedRarity === 'all'),
    ...raritySummaries.map((summary) =>
      new StringSelectMenuOptionBuilder()
        .setLabel(summary.rarity)
        .setDescription(formatDesc(summary))
        .setValue(summary.rarity)
        .setDefault(selectedRarity === summary.rarity)
    ),
  ];

  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder('Selecione uma raridade')
      .addOptions(options)
  );
}

/**
 * Monta a fileira de botões de navegação esquerda/direita compartilhada entre /lista e /summon.
 */
function buildPaginationRow(prevCustomId, pageCustomId, nextCustomId, page, totalPages) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(prevCustomId)
      .setLabel('Anterior')
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 0),
    new ButtonBuilder()
      .setCustomId(pageCustomId)
      .setLabel(`${page + 1} / ${totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(nextCustomId)
      .setLabel('Próxima')
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages - 1)
  );
}

/**
 * Monta a interface interativa de /lista com seleção de raridade, filtros e navegação esquerda/direita.
 */
function buildListResponse(user, state = {}) {
  const view = getCatalogView(user.id, animatronicsPool, userCollections, state);
  const rarityLabel = view.rarity === 'all' ? 'Todas' : view.rarity;
  const percent =
    view.counts.available > 0
      ? Math.round((view.counts.owned / view.counts.available) * 100)
      : 0;
  const progressBar = buildProgressBar(view.counts.owned, view.counts.available);

  const rangeStart = view.totalItems === 0 ? 0 : view.startIndex + 1;
  const rangeEnd = view.startIndex + view.items.length;

  const embed = new EmbedBuilder()
    .setTitle('📜 Catálogo de Animatronics')
    .setColor(LIST_EMBED_COLOR)
    .setDescription(
      [
        `Coleção (${rarityLabel}): **${view.counts.owned}/${view.counts.available}** (${percent}%) \`${progressBar}\``,
        `Filtro atual: **${FILTER_LABELS[view.filter]}**`,
        '',
        formatCatalogLines(view),
      ].join('\n')
    )
    .setFooter({
      text: `${user.username} • Página ${view.page + 1}/${view.totalPages} • Mostrando ${rangeStart}–${rangeEnd} de ${view.totalItems} • Apenas nome e raridade`,
    });

  const rarityRow = buildRaritySelectRow(
    `${LISTA_RARITY_PREFIX}|${user.id}|${view.filter}`,
    view.rarity,
    `${view.counts.overallOwned}/${view.counts.overallTotal} coletadas`,
    view.raritySummaries,
    (summary) => `${summary.owned}/${summary.total} coletadas`
  );

  const filterRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${LISTA_FILTER_PREFIX}|${user.id}|${view.rarity}|all`)
      .setLabel(`Disponíveis (${view.counts.available})`)
      .setEmoji('📋')
      .setStyle(view.filter === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${LISTA_FILTER_PREFIX}|${user.id}|${view.rarity}|owned`)
      .setLabel(`Possuídas (${view.counts.owned})`)
      .setEmoji('✅')
      .setStyle(view.filter === 'owned' ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${LISTA_FILTER_PREFIX}|${user.id}|${view.rarity}|missing`)
      .setLabel(`Faltam (${view.counts.missing})`)
      .setEmoji('🔒')
      .setStyle(view.filter === 'missing' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );

  const navRow = buildPaginationRow(
    `${LISTA_NAV_PREFIX}|${user.id}|${view.rarity}|${view.filter}|prev|${Math.max(0, view.page - 1)}`,
    `${LISTA_PAGE_PREFIX}|${user.id}`,
    `${LISTA_NAV_PREFIX}|${user.id}|${view.rarity}|${view.filter}|next|${Math.min(
      view.totalPages - 1,
      view.page + 1
    )}`,
    view.page,
    view.totalPages
  );

  return {
    embeds: [embed],
    components: [rarityRow, filterRow, navRow],
  };
}

/**
 * Monta a interface interativa de /summon para navegar por raridades e escolher qual sumonar.
 */
function buildSummonInterfaceResponse(user, state = {}) {
  const view = getSummonView(user.id, animatronicsPool, userCollections, state);
  const rarityLabel = view.rarity === 'all' ? 'Todas' : view.rarity;

  const lines =
    view.items.length > 0
      ? view.items.map(
          (item) => `🌟 **${item.name}** — \`${item.rarity}\` *(Na coleção: ${item.count}x)*`
        )
      : [
          `*Você ainda não possui nenhuma animatronic da raridade **${rarityLabel}**. Use \`/roll\` para tentar pegá-la!*`,
        ];

  const embed = new EmbedBuilder()
    .setTitle('🌟 Invocar Animatronic')
    .setColor(SUMMON_PICKER_COLOR)
    .setDescription(
      [
        `Raridade: **${rarityLabel}** • Disponíveis para invocar: **${view.totalItems}**`,
        '',
        ...lines,
      ].join('\n')
    )
    .setFooter({
      text: `${user.username} • Página ${view.page + 1}/${view.totalPages} • Clique em uma animatronic abaixo para exibir no chat`,
    });

  const rarityRow = buildRaritySelectRow(
    `${SUMMON_RARITY_PREFIX}|${user.id}`,
    view.rarity,
    `${view.totalOwnedOverall} possuídas no total`,
    view.raritySummaries,
    (summary) => `${summary.owned} possuídas`
  );

  const components = [rarityRow];

  if (view.items.length > 0) {
    const summonButtonsRow = new ActionRowBuilder().addComponents(
      view.items.map((item) =>
        new ButtonBuilder()
          .setCustomId(`${SUMMON_CAST_PREFIX}|${user.id}|${item.poolIndex}`)
          .setLabel(item.name)
          .setEmoji('🌟')
          .setStyle(RARITY_BUTTON_STYLES[item.rarity] ?? ButtonStyle.Secondary)
      )
    );
    components.push(summonButtonsRow);
  }

  const navRow = buildPaginationRow(
    `${SUMMON_NAV_PREFIX}|${user.id}|${view.rarity}|prev|${Math.max(0, view.page - 1)}`,
    `${SUMMON_PAGE_PREFIX}|${user.id}`,
    `${SUMMON_NAV_PREFIX}|${user.id}|${view.rarity}|next|${Math.min(
      view.totalPages - 1,
      view.page + 1
    )}`,
    view.page,
    view.totalPages
  );
  components.push(navRow);

  return {
    embeds: [embed],
    components,
  };
}

/**
 * Monta a mensagem pública de exibição (Summon) de uma animatronic possuída.
 */
function buildSummonResponse(user, item) {
  const attachment = new AttachmentBuilder(item.filePath, {
    name: item.attachmentName,
  });

  const embed = new EmbedBuilder()
    .setAuthor({
      name: `${user.username} invocou uma animatronic!`,
      iconURL: user.displayAvatarURL(),
    })
    .setTitle(`🌟 ${item.name}`)
    .setColor(item.color)
    .addFields(
      { name: 'Raridade', value: item.rarity, inline: true },
      { name: 'Na coleção', value: `${item.count}x`, inline: true }
    )
    .setImage(`attachment://${item.attachmentName}`)
    .setFooter({ text: 'Exibição de coleção • Use /summon para mostrar as suas!' })
    .setTimestamp();

  return {
    embeds: [embed],
    files: [attachment],
  };
}

async function registerGuildCommands(guild) {
  await guild.commands.set(commandsPayload);
}

/**
 * Presets de quantidade exibidos na troca de cópias.
 */
const TRADE_QTY_PRESETS = [1, 5, 10];

/**
 * Monta o texto com o estoque de Lucky Rolls guardados.
 */
function formatLuckyRollStock(stock) {
  if (stock.length === 0) {
    return '*nenhum*';
  }

  return stock.map((token) => `\`${token.luck}x\` ×${token.rolls}`).join(' • ');
}

/**
 * Monta a interface interativa de /trade: entrega de cópias e compra de Lucky Rolls.
 */
function buildTradeResponse(user, state = {}) {
  const view = getTradeView(
    user.id,
    animatronicsPool,
    userCollections,
    userTradePoints,
    userLuckyRolls,
    { poolIndex: state.poolIndex ?? null, cosmeticsPool, userCosmetics }
  );

  const rarityValues = getRarityTradeValues()
    .map((entry) => `${entry.rarity} \`${entry.value} pt${entry.value > 1 ? 's' : ''}\``)
    .join(' • ');

  const cosmeticLines =
    view.cosmetics.length > 0
      ? view.cosmetics.map((cosmetic) => {
          const bonus = `\`+${cosmetic.luckBonus}x\``;
          if (cosmetic.owned) {
            return `🩷 **${cosmetic.name}** — ${bonus} • **adquirido**`;
          }
          const price = cosmetic.affordable
            ? `**${cosmetic.cost} pts** ✅`
            : `**${cosmetic.cost} pts** 🔒 *(faltam ${cosmetic.missingPoints})*`;
          return `🛒 **${cosmetic.name}** — ${bonus} • ${price}`;
        })
      : ['*Nenhum cosmético encontrado em `FNIA_Icons/Cosmetic`.*'];

  const tradableLines =
    view.tradeable.length > 0
      ? view.tradeable.map(
          (item) =>
            `🔹 **${item.name}** — \`${item.rarity}\` • extras: **${item.tradable}** • vale **${item.tradableValue} pts**`
        )
      : ['*Você ainda não tem cópias repetidas. Duplicatas de `/roll` podem ser entregues aqui.*'];

  const offerLines = view.offers.map((offer) => {
    const rollLabel = offer.rolls > 1 ? `${offer.rolls} Lucky Rolls` : '1 Lucky Roll';
    return `${offer.affordable ? '✅' : '🔒'} \`${offer.cost} pts\` → **${rollLabel} ${offer.luck}x**`;
  });

  const description = [
    ...(state.notice ? [state.notice, ''] : []),
    `**Pontos de troca:** ${view.points} 🔹`,
    `**Lucky permanente (cosméticos):** +${view.cosmeticLuckBonus}x → \`${roundLuck(1 + view.cosmeticLuckBonus)}x\` base`,
    `**Lucky Rolls guardados:** ${formatLuckyRollStock(view.stock)}`,
    '',
    `Valor por cópia entregue: ${rarityValues}`,
    '',
    '**Cosméticos** (permanentes, o bônus de cada um se soma)',
    ...cosmeticLines,
    '',
    '**Cópias repetidas disponíveis**',
    ...tradableLines,
    '',
    '**Trocas de Lucky Rolls**',
    ...offerLines,
  ];

  const embed = new EmbedBuilder()
    .setTitle('🔁 Central de Trocas')
    .setColor(TRADE_EMBED_COLOR)
    .setDescription(description.join('\n'))
    .setFooter({
      text: `${user.username} • Cosméticos dão Lucky permanente • Você sempre mantém 1 cópia de cada animatronic`,
    });

  const components = [];

  if (view.tradeable.length > 0) {
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${TRADE_ITEM_PREFIX}|${user.id}`)
          .setPlaceholder('Escolha uma animatronic para entregar cópias extras')
          .addOptions(
            view.tradeable.slice(0, 25).map((item) =>
              new StringSelectMenuOptionBuilder()
                .setLabel(item.name)
                .setDescription(
                  `${item.rarity} • extras: ${item.tradable} • ${item.copyValue} pt por cópia`
                )
                .setValue(String(poolIndexById.get(item.id)))
                .setDefault(view.selected?.id === item.id)
            )
          )
      )
    );
  }

  if (view.selected) {
    const quantities = [
      ...new Set([
        ...TRADE_QTY_PRESETS.filter((quantity) => quantity < view.selected.tradable),
        view.selected.tradable,
      ]),
    ];

    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${TRADE_QTY_PREFIX}|${user.id}|${view.selectedPoolIndex}`)
          .setPlaceholder(`Quantas cópias de ${view.selected.name} entregar?`)
          .addOptions(
            quantities.map((quantity) =>
              new StringSelectMenuOptionBuilder()
                .setLabel(
                  quantity === view.selected.tradable
                    ? `x${quantity} (todas as extras)`
                    : `x${quantity}`
                )
                .setDescription(`Rende ${quantity * view.selected.copyValue} pts`)
                .setValue(String(quantity))
            )
          )
      )
    );
  }

  if (view.cosmetics.length > 0) {
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${TRADE_COSMETIC_PREFIX}|${user.id}`)
          .setPlaceholder('Comprar cosméticos (Lucky permanente)')
          .addOptions(
            view.cosmetics.slice(0, 25).map((cosmetic) =>
              new StringSelectMenuOptionBuilder()
                .setLabel(
                  `${cosmetic.name} • +${cosmetic.luckBonus}x${cosmetic.owned ? ' (adquirido)' : ''}`
                )
                .setDescription(
                  cosmetic.owned
                    ? 'Você já possui este cosmético'
                    : cosmetic.affordable
                      ? `${cosmetic.cost} pts • disponível agora`
                      : `${cosmetic.cost} pts • faltam ${cosmetic.missingPoints} pts`
                )
                .setValue(cosmetic.id)
            )
          )
      )
    );
  }

  components.push(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`${TRADE_BUY_PREFIX}|${user.id}|${view.selectedPoolIndex ?? '-'}`)
        .setPlaceholder('Comprar Lucky Rolls com seus pontos')
        .addOptions(
          view.offers.map((offer) =>
            new StringSelectMenuOptionBuilder()
              .setLabel(`${offer.rolls}x Lucky Roll ${offer.luck}x`)
              .setDescription(
                offer.affordable
                  ? `${offer.cost} pts • disponível agora`
                  : `${offer.cost} pts • faltam ${offer.missingPoints} pts`
              )
              .setValue(offer.id)
          )
        )
    )
  );

  return {
    embeds: [embed],
    components,
  };
}

async function handleTradeCommand(interaction) {
  await interaction.reply({
    ...buildTradeResponse(interaction.user),
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Monta o card de revelação de um cosmético recém-comprado.
 */
function buildCosmeticResponse(user, cosmetic, totalLuckBonus) {
  const attachment = new AttachmentBuilder(cosmetic.filePath, {
    name: cosmetic.attachmentName,
  });

  const embed = new EmbedBuilder()
    .setAuthor({
      name: `${user.username} desbloqueou um cosmético!`,
      iconURL: user.displayAvatarURL(),
    })
    .setTitle(`🩷 ${cosmetic.name}`)
    .setColor(cosmetic.color)
    .setDescription(cosmetic.description)
    .addFields(
      { name: 'Bônus do cosmético', value: `+${cosmetic.luckBonus}x`, inline: true },
      { name: 'Lucky permanente', value: `${roundLuck(1 + totalLuckBonus)}x`, inline: true }
    )
    .setImage(`attachment://${cosmetic.attachmentName}`)
    .setFooter({ text: 'Cosmético permanente • O bônus de cada cosmético se soma' })
    .setTimestamp();

  return {
    embeds: [embed],
    files: [attachment],
  };
}

async function handleTradeComponent(interaction) {
  const [prefix, ownerId, arg1] = interaction.customId.split('|');

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      content:
        'Apenas quem abriu a central de trocas pode interagir com ela. Use `/trade` para abrir a sua!',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const selectedPoolIndex = Number.parseInt(arg1, 10);
  const candidate = Number.isInteger(selectedPoolIndex) ? animatronicsPool[selectedPoolIndex] : null;
  const keepPoolIndex = candidate ? selectedPoolIndex : null;

  if (prefix === TRADE_ITEM_PREFIX && interaction.isStringSelectMenu()) {
    await interaction.update(
      buildTradeResponse(interaction.user, {
        poolIndex: Number.parseInt(interaction.values[0], 10),
      })
    );
    return;
  }

  if (prefix === TRADE_QTY_PREFIX && interaction.isStringSelectMenu()) {
    const result = depositTradeCopies(
      interaction.user.id,
      candidate?.id,
      Number.parseInt(interaction.values[0], 10),
      animatronicsPool,
      userCollections,
      userTradePoints
    );

    let notice;
    if (result.ok) {
      notice = `✅ Você entregou **${result.quantity}x ${result.item.name}** e ganhou **${result.pointsGained} pts** (total: **${result.totalPoints}**).`;
    } else if (result.reason === 'not-enough-copies') {
      notice = `⚠️ Você só pode entregar até **${result.tradable}** cópia(s) extra(s) dessa animatronic.`;
    } else {
      notice = '⚠️ Não foi possível concluir a troca. Reabra a interface com `/trade`.';
    }

    await interaction.update(buildTradeResponse(interaction.user, { poolIndex: keepPoolIndex, notice }));
    return;
  }

  if (prefix === TRADE_COSMETIC_PREFIX && interaction.isStringSelectMenu()) {
    const result = purchaseCosmetic(
      interaction.user.id,
      interaction.values[0],
      cosmeticsPool,
      userTradePoints,
      userCosmetics
    );

    let notice;
    if (result.ok) {
      notice = `🛒 Você comprou **${result.cosmetic.name}** (+${result.cosmetic.luckBonus}x de Lucky permanente) por **${result.cosmetic.cost} pts**! Lucky permanente total: **${roundLuck(1 + result.luckBonus)}x** (restam **${result.remainingPoints} pts**).`;
    } else if (result.reason === 'already-owned') {
      notice = `⚠️ Você já possui **${result.cosmetic.name}**.`;
    } else if (result.reason === 'not-enough-points') {
      notice = `⚠️ Faltam **${result.missingPoints} pts** para comprar **${result.cosmetic.name}**.`;
    } else {
      notice = '⚠️ Esse cosmético não está disponível. Reabra a interface com `/trade`.';
    }

    await interaction.update(buildTradeResponse(interaction.user, { poolIndex: keepPoolIndex, notice }));

    if (result.ok) {
      await interaction
        .followUp({
          ...buildCosmeticResponse(interaction.user, result.cosmetic, result.luckBonus),
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }
    return;
  }

  if (prefix === TRADE_BUY_PREFIX && interaction.isStringSelectMenu()) {
    const result = redeemTradeOffer(
      interaction.user.id,
      interaction.values[0],
      userTradePoints,
      userLuckyRolls
    );

    let notice;
    if (result.ok) {
      const { offer } = result;
      const rollLabel = offer.rolls > 1 ? `${offer.rolls} Lucky Rolls` : '1 Lucky Roll';
      notice = `🍀 Você trocou **${offer.cost} pts** por **${rollLabel} ${offer.luck}x**! Serão usados automaticamente nos seus próximos \`/roll\` (restam **${result.remainingPoints} pts**).`;
    } else if (result.reason === 'not-enough-points') {
      notice = `⚠️ Faltam **${result.missingPoints} pts** para essa troca.`;
    } else {
      notice = '⚠️ Essa troca não está mais disponível. Reabra a interface com `/trade`.';
    }

    await interaction.update(buildTradeResponse(interaction.user, { poolIndex: keepPoolIndex, notice }));
  }
}

/**
 * Seções navegáveis do /sobre.
 */
const ABOUT_SECTIONS = [
  { id: 'geral', label: 'Visão geral', emoji: 'ℹ️' },
  { id: 'raridades', label: 'Raridades', emoji: '🎨' },
  { id: 'lucky', label: 'Lucky', emoji: '🍀' },
  { id: 'trocas', label: 'Trocas', emoji: '🔁' },
  { id: 'comandos', label: 'Comandos', emoji: '📖' },
];

/**
 * Chance da raridade mais alta (última da configuração) considerando um multiplicador de Lucky.
 */
function rarestChanceAtLuck(luck) {
  const rarest = RARITY_CONFIGS[RARITY_CONFIGS.length - 1];
  const totalWeight = RARITY_CONFIGS.reduce(
    (sum, config) => sum + (config.luckAffected ? config.tierWeight * luck : config.tierWeight),
    0
  );
  const rarestWeight = rarest.luckAffected ? rarest.tierWeight * luck : rarest.tierWeight;

  return Number(((rarestWeight / totalWeight) * 100).toFixed(2));
}

/**
 * Monta os campos com a distribuição de raridades e as animatronics de cada uma.
 */
function buildRarityOverviewFields() {
  const totalWeight = RARITY_CONFIGS.reduce((sum, config) => sum + config.tierWeight, 0);

  return RARITY_CONFIGS.map((config) => {
    const items = animatronicsPool.filter((item) => item.rarity === config.label);
    if (items.length === 0) {
      return null;
    }

    const percent = Number(((config.tierWeight / totalWeight) * 100).toFixed(1));
    const perItem = Number(((config.tierWeight / items.length / totalWeight) * 100).toFixed(2));

    return {
      name: `${config.label} • ${percent}% dos giros`,
      value: [
        `**${items.length}** animatronic(s) • **${perItem}%** de chance cada uma`,
        items.map((item) => item.name).join(' • '),
      ].join('\n'),
    };
  }).filter(Boolean);
}

/**
 * Conteúdo textual de cada seção da interface de /sobre.
 */
function getAboutContent(sectionId) {
  const totalAnimatronics = animatronicsPool.length;
  const totalRarities = getAvailableRarities(animatronicsPool).length;
  const totalCosmeticLuck = roundLuck(
    cosmeticsPool.reduce((sum, cosmetic) => sum + cosmetic.luckBonus, 0)
  );

  if (sectionId === 'raridades') {
    return {
      title: '🎨 Raridades',
      description: [
        `O catálogo reúne **${totalAnimatronics} animatronics** em **${totalRarities} raridades**.`,
        'Cada raridade tem um peso fixo no sorteio, dividido igualmente entre as animatronics dela.',
        'O Lucky **não** altera o peso de Comum: ele multiplica Incomum e Raro, então a chance relativa de Comum cai conforme a sorte sobe.',
      ].join('\n'),
      fields: buildRarityOverviewFields(),
    };
  }

  if (sectionId === 'lucky') {
    const rareChances = [1, 2, 5]
      .map((luck) => `**${luck}x → ${rarestChanceAtLuck(luck)}%**`)
      .join(' • ');

    return {
      title: '🍀 Sistema de Lucky',
      description:
        'O Lucky é o multiplicador de sorte aplicado em cada giro. Ele vem de três fontes que se somam: o ciclo de giros, os cosméticos permanentes e os Lucky Rolls das trocas.',
      fields: [
        {
          name: `Ciclo de ${LUCKY_INTERVAL} giros`,
          value: `Todo **${LUCKY_INTERVAL}º giro** sai com **${BONUS_LUCK}x Lucky** e depois o contador volta ao normal. O rodapé do \`/roll\` mostra a posição atual, como \`Giro 3/${LUCKY_INTERVAL}\`.`,
        },
        {
          name: 'Como o multiplicador age',
          value: `Ele multiplica o peso de **Incomum** e **Raro**. Chance da raridade mais rara por giro: ${rareChances}.`,
        },
        {
          name: 'Fontes de sorte',
          value: [
            `🎟️ **Ciclo:** ${BONUS_LUCK}x a cada ${LUCKY_INTERVAL} giros`,
            `🩷 **Cosméticos:** bônus permanente que se acumula${totalCosmeticLuck > 0 ? ` (até +${totalCosmeticLuck}x hoje)` : ''}`,
            '🍀 **Lucky Rolls:** giros garantidos de 1.5x a 5x comprados em `/trade`',
          ].join('\n'),
        },
        {
          name: 'Lucky Rolls guardados',
          value:
            'São consumidos automaticamente no `/roll` e só quando o multiplicador deles é **maior** que o do ciclo — assim o bônus do 10º giro nunca é desperdiçado.',
        },
      ],
    };
  }

  if (sectionId === 'trocas') {
    return {
      title: '🔁 Trocas',
      description:
        'O `/trade` transforma cópias repetidas em pontos e os pontos em melhorias de sorte. Você **sempre mantém 1 cópia** de cada animatronic: só as duplicatas podem ser entregues.',
      fields: [
        {
          name: 'Valor por cópia entregue',
          value: getRarityTradeValues()
            .map((entry) => `**${entry.rarity}** — ${entry.value} pt${entry.value > 1 ? 's' : ''}`)
            .join('\n'),
        },
        {
          name: 'Cosméticos (Lucky permanente)',
          value: [
            ...(cosmeticsPool.length > 0
              ? cosmeticsPool.map(
                  (cosmetic) => `🩷 **${cosmetic.name}** — +${cosmetic.luckBonus}x por **${cosmetic.cost} pts**`
                )
              : ['*Nenhum cosmético disponível no momento.*']),
            'O bônus de cada cosmético comprado se soma para sempre.',
          ].join('\n'),
        },
        {
          name: 'Lucky Rolls',
          value: TRADE_OFFERS.map(
            (offer) =>
              `${offer.rolls}x Lucky Roll ${offer.luck}x — **${offer.cost} pts**`
          ).join('\n'),
        },
      ],
    };
  }

  if (sectionId === 'comandos') {
    return {
      title: '📖 Comandos',
      description: 'Cada comando e o que ele faz no dia a dia.',
      fields: [
        {
          name: '/roll',
          value:
            'Sorteia uma animatronic e registra na sua coleção. Mostra raridade, chance, Lucky aplicado e o progresso do ciclo, com botão de rolar novamente.',
        },
        {
          name: '/lista',
          value:
            'Catálogo completo com filtro por raridade e por possuídas/faltantes, barra de progresso e paginação.',
        },
        {
          name: '/summon',
          value:
            'Escolhe uma animatronic da sua coleção e a exibe no chat, mostrando raridade e quantas cópias você tem.',
        },
        {
          name: '/trade',
          value:
            'Central de trocas: entrega cópias repetidas, compra cosméticos de Lucky permanente e Lucky Rolls.',
        },
        {
          name: '/sobre',
          value: 'Esta página — explica raridades, Lucky, trocas e comandos.',
        },
      ],
    };
  }

  return {
    title: 'ℹ️ Sobre o FNIA RNG',
    description: [
      '**FNIA RNG** é um bot de **sorteio e coleção** inspirado em *Five Nights in Anime*.',
      'Cada `/roll` sorteia uma animatronic do catálogo: você acumula cópias, completa a coleção e transforma as duplicatas em vantagens de sorte.',
    ].join('\n'),
    fields: [
      {
        name: '🎯 O objetivo',
        value: `Coletar as **${totalAnimatronics} animatronics** distribuídas em **${totalRarities} raridades**. A coleção é individual e guarda quantas cópias você tem de cada uma.`,
      },
      {
        name: '🎲 O ciclo de jogo',
        value: [
          '**1.** `/roll` sorteia e registra na coleção',
          '**2.** `/lista` mostra o catálogo e o que ainda falta',
          '**3.** `/summon` exibe publicamente uma que você já tem',
          '**4.** `/trade` troca as duplicatas por sorte',
        ].join('\n'),
      },
      {
        name: '🍀 Sorte é progressão',
        value: `A cada **${LUCKY_INTERVAL} giros** o sorteio vem com **${BONUS_LUCK}x Lucky**, e dá para empilhar mais sorte com cosméticos permanentes e Lucky Rolls comprados em \`/trade\`.`,
      },
    ],
  };
}

/**
 * Monta a interface navegável de /sobre.
 */
function buildAboutResponse(sectionId = 'geral') {
  const section = ABOUT_SECTIONS.find((entry) => entry.id === sectionId) ?? ABOUT_SECTIONS[0];
  const content = getAboutContent(section.id);

  const embed = new EmbedBuilder()
    .setTitle(content.title)
    .setColor(ABOUT_EMBED_COLOR)
    .setDescription(content.description)
    .addFields(...content.fields)
    .setFooter({
      text: `FNIA RNG • Seção ${ABOUT_SECTIONS.indexOf(section) + 1}/${ABOUT_SECTIONS.length} • Use os botões para navegar`,
    });

  const payload = {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(
        ABOUT_SECTIONS.map((entry) =>
          new ButtonBuilder()
            .setCustomId(`${ABOUT_NAV_PREFIX}|${entry.id}`)
            .setLabel(entry.label)
            .setEmoji(entry.emoji)
            .setStyle(entry.id === section.id ? ButtonStyle.Primary : ButtonStyle.Secondary)
        )
      ),
    ],
  };

  if (section.id === 'geral' && infoImage) {
    embed.setImage(`attachment://${infoImage.attachmentName}`);
    payload.files = [
      new AttachmentBuilder(infoImage.filePath, {
        name: infoImage.attachmentName,
      }),
    ];
  }

  return payload;
}

async function handleAboutCommand(interaction) {
  await interaction.reply(buildAboutResponse());
}

async function handleAboutComponent(interaction) {
  const [, sectionId] = interaction.customId.split('|');
  await interaction.update(buildAboutResponse(sectionId));
}

async function handleSummonCommand(interaction) {
  const view = getSummonView(interaction.user.id, animatronicsPool, userCollections);
  if (view.totalOwnedOverall === 0) {
    await interaction.reply({
      content: 'Você ainda não possui nenhuma animatronic para sumonar. Use `/roll` para começar!',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    ...buildSummonInterfaceResponse(interaction.user),
    flags: MessageFlags.Ephemeral,
  });
}

async function handleSummonComponent(interaction) {
  const [prefix, ownerId, arg1, , arg3] = interaction.customId.split('|');

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'Apenas quem abriu este menu pode interagir com ele. Use `/summon` para abrir o seu!',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (prefix === SUMMON_RARITY_PREFIX && interaction.isStringSelectMenu()) {
    await interaction.update(
      buildSummonInterfaceResponse(interaction.user, {
        rarity: interaction.values[0],
        page: 0,
      })
    );
    return;
  }

  if (prefix === SUMMON_NAV_PREFIX && interaction.isButton()) {
    await interaction.update(
      buildSummonInterfaceResponse(interaction.user, {
        rarity: arg1,
        page: Number.parseInt(arg3, 10) || 0,
      })
    );
    return;
  }

  if (prefix === SUMMON_CAST_PREFIX && interaction.isButton()) {
    const poolIndex = Number.parseInt(arg1, 10);
    const candidate = Number.isInteger(poolIndex) ? animatronicsPool[poolIndex] : null;
    const item = candidate
      ? getSummonableItem(interaction.user.id, candidate.id, animatronicsPool, userCollections)
      : null;

    if (!item) {
      await interaction.reply({
        content: 'Essa animatronic não está disponível na sua coleção atual. Use `/roll` para obtê-la!',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.reply(buildSummonResponse(interaction.user, item));
  }
}

async function handleListaComponent(interaction) {
  const [prefix, ownerId, arg1, arg2, , arg4] = interaction.customId.split('|');

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'Apenas quem abriu esta lista pode interagir com ela. Use `/lista` para abrir a sua!',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  let nextState;
  if (prefix === LISTA_RARITY_PREFIX && interaction.isStringSelectMenu()) {
    nextState = {
      rarity: interaction.values[0],
      filter: arg1,
      page: 0,
    };
  } else if (prefix === LISTA_FILTER_PREFIX && interaction.isButton()) {
    nextState = {
      rarity: arg1,
      filter: arg2,
      page: 0,
    };
  } else if (prefix === LISTA_NAV_PREFIX && interaction.isButton()) {
    nextState = {
      rarity: arg1,
      filter: arg2,
      page: Number.parseInt(arg4, 10) || 0,
    };
  } else {
    return;
  }

  await interaction.update(buildListResponse(interaction.user, nextState));
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Bot online como ${readyClient.user.tag}`);
  const rarityBreakdown = getAvailableRarities(animatronicsPool)
    .map((rarity) => {
      const count = animatronicsPool.filter((item) => item.rarity === rarity).length;
      return `${rarity}: ${count}`;
    })
    .join(' | ');
  console.log(`Animatronics carregadas (${animatronicsPool.length} — ${rarityBreakdown})`);

  if (cosmeticsPool.length > 0) {
    const cosmeticBreakdown = cosmeticsPool
      .map((cosmetic) => `${cosmetic.name}: +${cosmetic.luckBonus}x (${cosmetic.cost} pts)`)
      .join(' | ');
    console.log(`Cosméticos carregados (${cosmeticsPool.length} — ${cosmeticBreakdown})`);
  }

  for (const guild of readyClient.guilds.cache.values()) {
    try {
      await registerGuildCommands(guild);
      console.log(`Comandos /roll, /lista, /summon, /trade e /sobre registrados no servidor: ${guild.name}`);
    } catch (error) {
      console.error(`Falha ao registrar comandos em ${guild.name}:`, error);
    }
  }
});

client.on(Events.GuildCreate, async (guild) => {
  try {
    await registerGuildCommands(guild);
    console.log(`Comandos /roll, /lista, /summon, /trade e /sobre registrados no novo servidor: ${guild.name}`);
  } catch (error) {
    console.error(`Falha ao registrar comandos em ${guild.name}:`, error);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'roll') {
        await interaction.reply(buildRollResponse(interaction.user));
        return;
      }

      if (interaction.commandName === 'lista') {
        await interaction.reply(buildListResponse(interaction.user));
        return;
      }

      if (interaction.commandName === 'summon') {
        await handleSummonCommand(interaction);
        return;
      }

      if (interaction.commandName === 'trade') {
        await handleTradeCommand(interaction);
        return;
      }

      if (interaction.commandName === 'sobre') {
        await handleAboutCommand(interaction);
        return;
      }
    }

    if (interaction.isButton() && interaction.customId.startsWith('sobre_')) {
      await handleAboutComponent(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId === REROLL_BUTTON_ID) {
      await interaction.reply(buildRollResponse(interaction.user));
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      interaction.customId.startsWith('summon_')
    ) {
      await handleSummonComponent(interaction);
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      interaction.customId.startsWith('trade_')
    ) {
      await handleTradeComponent(interaction);
      return;
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      interaction.customId.startsWith('lista_')
    ) {
      await handleListaComponent(interaction);
    }
  } catch (error) {
    console.error('Erro ao processar interação:', error);
    const errorReply = {
      content: 'Ocorreu um erro ao processar o comando. Tente novamente.',
      flags: MessageFlags.Ephemeral,
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorReply).catch(() => {});
    } else {
      await interaction.reply(errorReply).catch(() => {});
    }
  }
});

client.login(token);
