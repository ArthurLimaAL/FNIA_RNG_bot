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
const { getAvailableRarities, getCatalogView, loadAnimatronics, rollForUser } = require('./rng');

const REROLL_BUTTON_ID = 'rng_reroll';
const LISTA_RARITY_PREFIX = 'lista_rarity';
const LISTA_FILTER_PREFIX = 'lista_filter';
const LISTA_NAV_PREFIX = 'lista_nav';
const LISTA_PAGE_PREFIX = 'lista_page';

const LUCKY_EMBED_COLOR = 0xf1c40f;
const LIST_EMBED_COLOR = 0x5865f2;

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

const commandsPayload = [rollCommand.toJSON(), listCommand.toJSON()];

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

  const rarityOptions = [
    new StringSelectMenuOptionBuilder()
      .setLabel('Todas as raridades')
      .setDescription(`${view.counts.overallOwned}/${view.counts.overallTotal} coletadas`)
      .setValue('all')
      .setDefault(view.rarity === 'all'),
    ...view.raritySummaries.map((summary) =>
      new StringSelectMenuOptionBuilder()
        .setLabel(summary.rarity)
        .setDescription(`${summary.owned}/${summary.total} coletadas`)
        .setValue(summary.rarity)
        .setDefault(view.rarity === summary.rarity)
    ),
  ];

  const rarityRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${LISTA_RARITY_PREFIX}|${user.id}|${view.filter}`)
      .setPlaceholder('Selecione uma raridade')
      .addOptions(rarityOptions)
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

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(
        `${LISTA_NAV_PREFIX}|${user.id}|${view.rarity}|${view.filter}|prev|${Math.max(0, view.page - 1)}`
      )
      .setLabel('Anterior')
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(view.page <= 0),
    new ButtonBuilder()
      .setCustomId(`${LISTA_PAGE_PREFIX}|${user.id}`)
      .setLabel(`${view.page + 1} / ${view.totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(
        `${LISTA_NAV_PREFIX}|${user.id}|${view.rarity}|${view.filter}|next|${Math.min(
          view.totalPages - 1,
          view.page + 1
        )}`
      )
      .setLabel('Próxima')
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(view.page >= view.totalPages - 1)
  );

  return {
    embeds: [embed],
    components: [rarityRow, filterRow, navRow],
  };
}

async function registerGuildCommands(guild) {
  await guild.commands.set(commandsPayload);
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
      console.log(`Comandos /roll e /lista registrados no servidor: ${guild.name}`);
    } catch (error) {
      console.error(`Falha ao registrar comandos em ${guild.name}:`, error);
    }
  }
});

client.on(Events.GuildCreate, async (guild) => {
  try {
    await registerGuildCommands(guild);
    console.log(`Comandos /roll e /lista registrados no novo servidor: ${guild.name}`);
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
    }

    if (interaction.isButton() && interaction.customId === REROLL_BUTTON_ID) {
      await interaction.reply(buildRollResponse(interaction.user));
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
