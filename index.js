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
  getAvailableRarities,
  getCatalogView,
  getSummonView,
  getSummonableItem,
  loadAnimatronics,
  rollForUser,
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

const LUCKY_EMBED_COLOR = 0xf1c40f;
const LIST_EMBED_COLOR = 0x5865f2;
const SUMMON_PICKER_COLOR = 0x9b59b6;

const FILTER_LABELS = {
  all: 'Disponíveis',
  owned: 'Possuídas',
  missing: 'Faltam coletar',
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

const userRollCounts = new Map();
const userCollections = new Map();

const rollCommand = new SlashCommandBuilder()
  .setName('roll')
  .setDescription('Sorteia uma animatronic disponível!');

const listCommand = new SlashCommandBuilder()
  .setName('lista')
  .setDescription('Mostra as animatronics disponíveis, as que você possui e as que faltam.');

const summonCommand = new SlashCommandBuilder()
  .setName('summon')
  .setDescription('Abre uma interface para navegar por raridades e exibir uma animatronic sua!');

const commandsPayload = [rollCommand.toJSON(), listCommand.toJSON(), summonCommand.toJSON()];

/**
 * Monta o texto do rodapé indicando o progresso até o próximo giro 2x Lucky.
 */
function buildRollFooter(username, result) {
  const progress = `Giro ${result.cyclePosition}/${result.cycleLength}`;

  if (result.isLuckyRoll) {
    return `Rolado por ${username} • ${progress} (2x Lucky!) • Próximo volta para 1x`;
  }

  if (result.nextIsLucky) {
    return `Rolado por ${username} • ${progress} • Próximo giro terá 2x Lucky!`;
  }

  return `Rolado por ${username} • ${progress} • ${result.luck}x Lucky`;
}

/**
 * Monta a resposta (embed + anexo + botão) para um sorteio.
 */
function buildRollResponse(user) {
  const result = rollForUser(user.id, animatronicsPool, userRollCounts, Math.random, userCollections);
  const attachment = new AttachmentBuilder(result.filePath, {
    name: result.attachmentName,
  });

  const collectionStatus = result.isNewDiscovery
    ? '✨ **Nova na sua coleção!**'
    : `📦 Na coleção: **${result.collectionCount}x**`;

  const embed = new EmbedBuilder()
    .setTitle(result.isLuckyRoll ? `✨ 🎲 ${result.name}` : `🎲 ${result.name}`)
    .setDescription(collectionStatus)
    .setColor(result.isLuckyRoll ? LUCKY_EMBED_COLOR : result.color)
    .addFields(
      { name: 'Raridade', value: result.rarity, inline: true },
      { name: 'Chance', value: `1 em ${result.oneIn} (${result.chancePercent}%)`, inline: true },
      {
        name: '🍀 Lucky',
        value: result.isLuckyRoll ? `${result.luck}x (Bônus de 10º giro!)` : `${result.luck}x`,
        inline: true,
      }
    )
    .setImage(`attachment://${result.attachmentName}`)
    .setFooter({ text: buildRollFooter(user.username, result) })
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
          .setStyle(item.rarity === 'Incomum' ? ButtonStyle.Success : ButtonStyle.Primary)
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

  for (const guild of readyClient.guilds.cache.values()) {
    try {
      await registerGuildCommands(guild);
      console.log(`Comandos /roll, /lista e /summon registrados no servidor: ${guild.name}`);
    } catch (error) {
      console.error(`Falha ao registrar comandos em ${guild.name}:`, error);
    }
  }
});

client.on(Events.GuildCreate, async (guild) => {
  try {
    await registerGuildCommands(guild);
    console.log(`Comandos /roll, /lista e /summon registrados no novo servidor: ${guild.name}`);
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
