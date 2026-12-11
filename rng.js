const fs = require('node:fs');
const path = require('node:path');

const ICONS_DIR = path.join(__dirname, 'FNIA_Icons');
const COMMON_ICONS_DIR = path.join(ICONS_DIR, 'Comum');
const COSMETICS_DIR = path.join(ICONS_DIR, 'Cosmetic');
const INFO_ICONS_DIR = path.join(ICONS_DIR, 'Icon_Info');
const IMAGE_EXTENSIONS = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif']);

const LUCKY_INTERVAL = 10;
const BASE_LUCK = 1;
const BONUS_LUCK = 2;
const DEFAULT_PAGE_SIZE = 3;

const RARITY_CONFIGS = [
  {
    folder: 'Comum',
    label: 'Comum',
    color: 0x95a5a6,
    tierWeight: 80,
    luckAffected: false,
    tradeValue: 1,
  },
  {
    folder: 'Incomum',
    label: 'Incomum',
    color: 0x2ecc71,
    tierWeight: 15,
    luckAffected: true,
    tradeValue: 5,
  },
  {
    folder: 'Raro',
    label: 'Raro',
    color: 0x3498db,
    tierWeight: 5,
    luckAffected: true,
    tradeValue: 20,
  },
];

/**
 * Pontos de troca ganhos por cópia entregue, por raridade.
 * Comum acumula muito rápido, então vale pouco; Raro vale 20x mais.
 */
const RARITY_TRADE_VALUES = new Map(
  RARITY_CONFIGS.map((rarityConfig) => [rarityConfig.label, rarityConfig.tradeValue])
);

/**
 * Tabela de trocas: cópias viram Lucky Rolls garantidos com multiplicador.
 * O custo cresce de forma quadrática em relação ao multiplicador, para que
 * multiplicadores altos exijam muitas cópias mesmo de animatronics comuns.
 * Ex.: 1 Lucky Roll 1.5x = 10 pts (10 comuns) / 1 Lucky Roll 5x = 140 pts.
 */
const TRADE_OFFERS = [
  { id: 'lucky_1_5x_1', rolls: 1, luck: 1.5, cost: 10 },
  { id: 'lucky_1_5x_2', rolls: 2, luck: 1.5, cost: 18 },
  { id: 'lucky_1_5x_3', rolls: 3, luck: 1.5, cost: 25 },
  { id: 'lucky_2x_1', rolls: 1, luck: 2, cost: 20 },
  { id: 'lucky_2x_2', rolls: 2, luck: 2, cost: 36 },
  { id: 'lucky_2_5x_1', rolls: 1, luck: 2.5, cost: 35 },
  { id: 'lucky_2_5x_2', rolls: 2, luck: 2.5, cost: 60 },
  { id: 'lucky_3x_1', rolls: 1, luck: 3, cost: 55 },
  { id: 'lucky_4x_1', rolls: 1, luck: 4, cost: 90 },
  { id: 'lucky_5x_1', rolls: 1, luck: 5, cost: 140 },
];

/**
 * Bônus de Lucky permanente de cada cosmético de FNIA_Icons/Cosmetic.
 * O bônus de todos os cosméticos é somado: Bonnet (+0.25x) + Helpy (+0.35x) = +0.6x.
 * Arquivos sem configuração aqui entram com os valores padrão.
 */
const DEFAULT_COSMETIC_LUCK = 0.25;
const DEFAULT_COSMETIC_COST = 60;

const COSMETIC_CONFIGS = [
  {
    key: 'bonnet',
    name: 'Bonnet',
    luckBonus: 0.25,
    cost: 50,
    color: 0xff7ab8,
    description: 'Laço rosa que dá +0.25x de Lucky em todos os giros.',
  },
  {
    key: 'helpy',
    name: 'Helpy',
    luckBonus: 0.35,
    cost: 75,
    color: 0xb39ddb,
    description: 'Cartola de palco que dá +0.35x de Lucky em todos os giros.',
  },
];

/**
 * Formata o nome do arquivo de ícone para exibição amigável.
 * Ex.: "Bonnie_FNIA_1.webp" -> "Bonnie (FNIA 1)"
 *      "Phone_Girl_Convention UL.webp" -> "Phone Girl (Convention UL)"
 */
function formatAnimatronicName(filename) {
  const baseName = path.basename(filename, path.extname(filename));
  const seriesMatch = baseName.match(/^(.+?)_((?:FNIA_|Convention\b).*)$/i);

  if (seriesMatch) {
    const character = seriesMatch[1].replace(/_/g, ' ');
    const series = seriesMatch[2].replace(/_/g, ' ');
    return `${character} (${series})`;
  }

  return baseName.replace(/_/g, ' ');
}

/**
 * Percorre recursivamente uma pasta e retorna todos os arquivos de imagem suportados.
 */
function collectImageFiles(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectImageFiles(fullPath));
      continue;
    }

    if (entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

/**
 * Carrega as animatronics de uma configuração de raridade específica.
 */
function loadRarityAnimatronics(rarityConfig, rarityDir) {
  const imageFiles = collectImageFiles(rarityDir);
  if (imageFiles.length === 0) {
    return [];
  }

  const perItemWeight = rarityConfig.tierWeight / imageFiles.length;

  return imageFiles.map((filePath) => {
    const rawFileName = path.basename(filePath);
    const relativeId = path.relative(rarityDir, filePath).replace(/\\/g, '/');

    return {
      id: `${rarityConfig.label}:${relativeId}`,
      name: formatAnimatronicName(rawFileName),
      rarity: rarityConfig.label,
      color: rarityConfig.color,
      luckAffected: rarityConfig.luckAffected,
      weight: perItemWeight,
      filePath,
      attachmentName: rawFileName.replace(/\s+/g, '_'),
    };
  });
}

/**
 * Carrega todas as animatronics das raridades configuradas em FNIA_Icons.
 */
function loadAnimatronics(iconsDir = ICONS_DIR) {
  const pool = [];

  for (const rarityConfig of RARITY_CONFIGS) {
    const rarityDir = path.join(iconsDir, rarityConfig.folder);
    pool.push(...loadRarityAnimatronics(rarityConfig, rarityDir));
  }

  return pool;
}

/**
 * Carrega apenas as animatronics de raridade Comum da pasta FNIA_Icons/Comum.
 */
function loadCommonAnimatronics(iconsDir = COMMON_ICONS_DIR) {
  return loadRarityAnimatronics(RARITY_CONFIGS[0], iconsDir);
}

/**
 * Carrega os cosméticos de FNIA_Icons/Cosmetic, aplicando a configuração de bônus/custo.
 */
function loadCosmetics(cosmeticsDir = COSMETICS_DIR) {
  return collectImageFiles(cosmeticsDir).map((filePath) => {
    const rawFileName = path.basename(filePath);
    const key = path.basename(rawFileName, path.extname(rawFileName)).toLowerCase().trim();
    const config = COSMETIC_CONFIGS.find((entry) => entry.key === key) ?? {};

    return {
      id: `cosmetic:${key}`,
      key,
      name: config.name ?? formatAnimatronicName(rawFileName),
      description: config.description ?? 'Aumenta o Lucky de todos os seus giros.',
      luckBonus: config.luckBonus ?? DEFAULT_COSMETIC_LUCK,
      cost: config.cost ?? DEFAULT_COSMETIC_COST,
      color: config.color ?? 0x9b59b6,
      filePath,
      attachmentName: rawFileName.replace(/\s+/g, '_'),
    };
  });
}

/**
 * Carrega a imagem de apresentação de FNIA_Icons/Icon_Info usada em /sobre.
 */
function loadInfoImage(iconInfoDir = INFO_ICONS_DIR) {
  const [filePath] = collectImageFiles(iconInfoDir);
  if (!filePath) {
    return null;
  }

  return {
    filePath,
    attachmentName: path.basename(filePath).replace(/\s+/g, '_'),
  };
}

/**
 * Arredonda multiplicadores de Lucky evitando sobras de ponto flutuante (ex.: 1.7000000000000002).
 */
function roundLuck(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Calcula o multiplicador de Lucky e a posição no ciclo de 10 giros.
 */
function getLuckState(rollNumber) {
  const isLuckyRoll = rollNumber > 0 && rollNumber % LUCKY_INTERVAL === 0;
  const luck = isLuckyRoll ? BONUS_LUCK : BASE_LUCK;
  const cyclePosition = isLuckyRoll ? LUCKY_INTERVAL : rollNumber % LUCKY_INTERVAL;
  const nextIsLucky = (rollNumber + 1) % LUCKY_INTERVAL === 0;

  return {
    rollNumber,
    cyclePosition,
    cycleLength: LUCKY_INTERVAL,
    luck,
    isLuckyRoll,
    nextIsLucky,
  };
}

/**
 * Registra uma animatronic obtida na coleção do usuário.
 */
function recordUserRoll(userId, item, userCollections) {
  if (!userCollections) {
    return { count: 1, isNew: true };
  }

  let collection = userCollections.get(userId);
  if (!collection) {
    collection = new Map();
    userCollections.set(userId, collection);
  }

  const previousCount = collection.get(item.id) ?? 0;
  const nextCount = previousCount + 1;
  collection.set(item.id, nextCount);

  return {
    count: nextCount,
    isNew: previousCount === 0,
  };
}

/**
 * Sorteia uma animatronic da lista considerando os pesos e o multiplicador de Lucky.
 */
function rollAnimatronic(pool, options = {}) {
  const { luck = BASE_LUCK, randomFn = Math.random } =
    typeof options === 'function' ? { randomFn: options } : options;

  if (!Array.isArray(pool) || pool.length === 0) {
    throw new Error('Nenhuma animatronic disponível para o sorteio.');
  }

  const weightedPool = pool.map((item) => ({
    ...item,
    effectiveWeight: item.luckAffected ? item.weight * luck : item.weight,
  }));

  const totalWeight = weightedPool.reduce((sum, item) => sum + item.effectiveWeight, 0);
  let target = randomFn() * totalWeight;

  const formatResult = (chosen) => ({
    ...chosen,
    luck,
    chancePercent: Number(((chosen.effectiveWeight / totalWeight) * 100).toFixed(2)),
    oneIn: Math.round(totalWeight / chosen.effectiveWeight),
  });

  for (const item of weightedPool) {
    target -= item.effectiveWeight;
    if (target < 0) {
      return formatResult(item);
    }
  }

  return formatResult(weightedPool[weightedPool.length - 1]);
}

/**
 * Avança o contador de giros do usuário, realiza o sorteio e registra na coleção.
 * O Lucky final soma três fontes: o ciclo de 10 giros, o bônus permanente dos
 * cosméticos comprados em /trade e, quando vale a pena, um Lucky Roll guardado.
 * O Lucky Roll é consumido apenas quando supera o multiplicador do ciclo, para
 * nunca desperdiçar o bônus de 10º giro.
 */
function rollForUser(
  userId,
  pool,
  userRollCounts,
  randomFn = Math.random,
  userCollections = null,
  userLuckyRolls = null,
  cosmeticsPool = [],
  userCosmetics = null
) {
  const nextRollNumber = (userRollCounts.get(userId) ?? 0) + 1;
  userRollCounts.set(userId, nextRollNumber);

  const luckState = getLuckState(nextRollNumber);
  const cosmeticLuck = getCosmeticLuckBonus(userId, cosmeticsPool, userCosmetics);
  const luckyToken = consumeLuckyRollToken(userLuckyRolls, userId, luckState.luck);
  const luck = roundLuck((luckyToken ? luckyToken.luck : luckState.luck) + cosmeticLuck);
  const result = rollAnimatronic(pool, { luck, randomFn });
  const collectionState = recordUserRoll(userId, result, userCollections);

  return {
    ...result,
    ...luckState,
    luck,
    cosmeticLuck,
    usedLuckyRoll: Boolean(luckyToken),
    collectionCount: collectionState.count,
    isNewDiscovery: collectionState.isNew,
  };
}

/**
 * Valor em pontos de troca de uma cópia da animatronic informada.
 */
function getCopyTradeValue(item) {
  return RARITY_TRADE_VALUES.get(item?.rarity) ?? 1;
}

/**
 * Lista as raridades configuradas com o respectivo valor de troca por cópia.
 */
function getRarityTradeValues() {
  return RARITY_CONFIGS.map((rarityConfig) => ({
    rarity: rarityConfig.label,
    value: rarityConfig.tradeValue,
  }));
}

/**
 * Lista as animatronics do usuário com cópias extras (a última cópia é sempre preservada).
 */
function getTradeableAnimatronics(userId, pool, userCollections) {
  return getOwnedAnimatronics(userId, pool, userCollections)
    .map((item) => {
      const copyValue = getCopyTradeValue(item);
      const tradable = Math.max(0, item.count - 1);
      return {
        ...item,
        copyValue,
        tradable,
        tradableValue: tradable * copyValue,
      };
    })
    .filter((item) => item.tradable > 0);
}

/**
 * Retorna os Lucky Rolls guardados do usuário, agrupados por multiplicador.
 */
function getLuckyRollStock(userLuckyRolls, userId) {
  const tokens = userLuckyRolls?.get(userId) ?? [];

  return tokens
    .filter((token) => token.rolls > 0)
    .map((token) => ({ luck: token.luck, rolls: token.rolls }))
    .sort((a, b) => a.luck - b.luck);
}

/**
 * Total de Lucky Rolls guardados do usuário.
 */
function countLuckyRolls(userLuckyRolls, userId) {
  return getLuckyRollStock(userLuckyRolls, userId).reduce((sum, token) => sum + token.rolls, 0);
}

/**
 * Consome o Lucky Roll guardado de maior multiplicador que ainda seja melhor que o atual.
 */
function consumeLuckyRollToken(userLuckyRolls, userId, minimumLuck = BASE_LUCK) {
  const tokens = userLuckyRolls?.get(userId);
  if (!Array.isArray(tokens) || tokens.length === 0) {
    return null;
  }

  const candidates = tokens.filter((token) => token.rolls > 0 && token.luck > minimumLuck);
  if (candidates.length === 0) {
    return null;
  }

  const chosen = candidates.reduce((best, token) => (token.luck > best.luck ? token : best));
  chosen.rolls -= 1;

  if (chosen.rolls <= 0) {
    tokens.splice(tokens.indexOf(chosen), 1);
  }

  return { luck: chosen.luck };
}

/**
 * Entrega cópias repetidas de uma animatronic e credita os pontos de troca do usuário.
 */
function depositTradeCopies(userId, itemId, quantity, pool, userCollections, userTradePoints) {
  const collection = userCollections?.get(userId);
  const owned = collection ? getOwnedAnimatronics(userId, pool, userCollections) : [];
  const item = owned.find((entry) => entry.id === itemId);

  if (!collection || !item) {
    return { ok: false, reason: 'not-owned' };
  }

  const tradable = item.count - 1;
  const requested = Math.floor(Number(quantity));

  if (!Number.isInteger(requested) || requested <= 0) {
    return { ok: false, reason: 'invalid-quantity' };
  }

  if (requested > tradable) {
    return { ok: false, reason: 'not-enough-copies', tradable };
  }

  const copyValue = getCopyTradeValue(item);
  const pointsGained = requested * copyValue;
  const remainingCount = item.count - requested;

  collection.set(item.id, remainingCount);

  const totalPoints = (userTradePoints.get(userId) ?? 0) + pointsGained;
  userTradePoints.set(userId, totalPoints);

  return {
    ok: true,
    quantity: requested,
    pointsGained,
    totalPoints,
    remainingCount,
    item: { id: item.id, name: item.name, rarity: item.rarity, copyValue },
  };
}

/**
 * Troca pontos por um pacote de Lucky Rolls garantidos.
 */
function redeemTradeOffer(userId, offerId, userTradePoints, userLuckyRolls) {
  const offer = TRADE_OFFERS.find((entry) => entry.id === offerId);
  if (!offer) {
    return { ok: false, reason: 'unknown-offer' };
  }

  const availablePoints = userTradePoints.get(userId) ?? 0;
  if (availablePoints < offer.cost) {
    return { ok: false, reason: 'not-enough-points', missingPoints: offer.cost - availablePoints };
  }

  userTradePoints.set(userId, availablePoints - offer.cost);

  let tokens = userLuckyRolls.get(userId);
  if (!tokens) {
    tokens = [];
    userLuckyRolls.set(userId, tokens);
  }

  const existing = tokens.find((token) => token.luck === offer.luck);
  if (existing) {
    existing.rolls += offer.rolls;
  } else {
    tokens.push({ luck: offer.luck, rolls: offer.rolls });
    tokens.sort((a, b) => a.luck - b.luck);
  }

  return {
    ok: true,
    offer: { ...offer },
    remainingPoints: availablePoints - offer.cost,
  };
}

/**
 * Retorna os cosméticos que o usuário já comprou.
 */
function getOwnedCosmetics(userId, cosmeticsPool, userCosmetics) {
  const owned = userCosmetics?.get(userId);
  if (!owned || owned.size === 0) {
    return [];
  }

  return (cosmeticsPool ?? []).filter((cosmetic) => owned.has(cosmetic.id));
}

/**
 * Soma o bônus de Lucky de todos os cosméticos do usuário.
 */
function getCosmeticLuckBonus(userId, cosmeticsPool, userCosmetics) {
  const total = getOwnedCosmetics(userId, cosmeticsPool, userCosmetics).reduce(
    (sum, cosmetic) => sum + cosmetic.luckBonus,
    0
  );

  return roundLuck(total);
}

/**
 * Compra um cosmético usando os pontos de troca. Cada cosmético é único e o
 * bônus de todos os que o usuário possui é somado nos giros.
 */
function purchaseCosmetic(userId, cosmeticId, cosmeticsPool, userTradePoints, userCosmetics) {
  const cosmetic = (cosmeticsPool ?? []).find((entry) => entry.id === cosmeticId);
  if (!cosmetic) {
    return { ok: false, reason: 'unknown-cosmetic' };
  }

  let owned = userCosmetics.get(userId);
  if (owned?.has(cosmetic.id)) {
    return { ok: false, reason: 'already-owned', cosmetic };
  }

  const availablePoints = userTradePoints.get(userId) ?? 0;
  if (availablePoints < cosmetic.cost) {
    return {
      ok: false,
      reason: 'not-enough-points',
      cosmetic,
      missingPoints: cosmetic.cost - availablePoints,
    };
  }

  userTradePoints.set(userId, availablePoints - cosmetic.cost);

  if (!owned) {
    owned = new Set();
    userCosmetics.set(userId, owned);
  }
  owned.add(cosmetic.id);

  return {
    ok: true,
    cosmetic,
    remainingPoints: availablePoints - cosmetic.cost,
    luckBonus: getCosmeticLuckBonus(userId, cosmeticsPool, userCosmetics),
  };
}

/**
 * Monta o modelo de dados da interface de /trade.
 */
function getTradeView(userId, pool, userCollections, userTradePoints, userLuckyRolls, options = {}) {
  const { poolIndex = null, cosmeticsPool = [], userCosmetics = null } = options;

  const points = userTradePoints?.get(userId) ?? 0;
  const stock = getLuckyRollStock(userLuckyRolls, userId);
  const tradeable = getTradeableAnimatronics(userId, pool, userCollections);
  const ownedCosmetics = getOwnedCosmetics(userId, cosmeticsPool, userCosmetics);

  const selectedPoolIndex = Number.isInteger(poolIndex) ? poolIndex : null;
  const candidate = selectedPoolIndex !== null ? pool[selectedPoolIndex] : null;
  const selected = candidate
    ? tradeable.find((item) => item.id === candidate.id) ?? null
    : null;

  return {
    points,
    stock,
    totalLuckyRolls: stock.reduce((sum, token) => sum + token.rolls, 0),
    tradeable,
    selected,
    selectedPoolIndex: selected ? selectedPoolIndex : null,
    cosmetics: (cosmeticsPool ?? []).map((cosmetic) => {
      const owned = ownedCosmetics.some((entry) => entry.id === cosmetic.id);
      return {
        ...cosmetic,
        owned,
        affordable: points >= cosmetic.cost,
        missingPoints: Math.max(0, cosmetic.cost - points),
      };
    }),
    ownedCosmetics,
    cosmeticLuckBonus: roundLuck(
      ownedCosmetics.reduce((sum, cosmetic) => sum + cosmetic.luckBonus, 0)
    ),
    offers: TRADE_OFFERS.map((offer) => ({
      ...offer,
      affordable: points >= offer.cost,
      missingPoints: Math.max(0, offer.cost - points),
    })),
  };
}

/**
 * Retorna a lista de raridades distintas presentes no catálogo.
 */
function getAvailableRarities(pool) {
  const rarities = [];
  for (const item of pool) {
    if (!rarities.includes(item.rarity)) {
      rarities.push(item.rarity);
    }
  }
  return rarities;
}

/**
 * Filtra, contabiliza e pagina o catálogo para exibição na interface de /lista.
 */
function getCatalogView(userId, pool, userCollections, options = {}) {
  const {
    rarity = 'all',
    filter = 'all',
    page = 0,
    pageSize = DEFAULT_PAGE_SIZE,
  } = options;

  const userCollection = userCollections?.get(userId) ?? new Map();
  const availableRarities = getAvailableRarities(pool);
  const normalizedRarity = availableRarities.includes(rarity) ? rarity : 'all';
  const normalizedFilter = ['all', 'owned', 'missing'].includes(filter) ? filter : 'all';

  const rarityPool =
    normalizedRarity === 'all'
      ? pool
      : pool.filter((item) => item.rarity === normalizedRarity);

  const enriched = rarityPool.map((item) => {
    const count = userCollection.get(item.id) ?? 0;
    return {
      id: item.id,
      name: item.name,
      rarity: item.rarity,
      owned: count > 0,
      count,
    };
  });

  const ownedItems = enriched.filter((item) => item.owned);
  const missingItems = enriched.filter((item) => !item.owned);

  let filteredItems = enriched;
  if (normalizedFilter === 'owned') {
    filteredItems = ownedItems;
  } else if (normalizedFilter === 'missing') {
    filteredItems = missingItems;
  }

  const totalItems = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(0, page), totalPages - 1);
  const startIndex = currentPage * pageSize;
  const items = filteredItems.slice(startIndex, startIndex + pageSize);

  const raritySummaries = availableRarities.map((rarityName) => {
    const itemsInRarity = pool.filter((item) => item.rarity === rarityName);
    const ownedInRarity = itemsInRarity.filter((item) => (userCollection.get(item.id) ?? 0) > 0);
    return {
      rarity: rarityName,
      total: itemsInRarity.length,
      owned: ownedInRarity.length,
    };
  });

  const totalOwnedOverall = pool.filter((item) => (userCollection.get(item.id) ?? 0) > 0).length;

  return {
    rarity: normalizedRarity,
    filter: normalizedFilter,
    items,
    page: currentPage,
    totalPages,
    pageSize,
    totalItems,
    startIndex,
    counts: {
      available: enriched.length,
      owned: ownedItems.length,
      missing: missingItems.length,
      overallTotal: pool.length,
      overallOwned: totalOwnedOverall,
    },
    raritySummaries,
  };
}

/**
 * Retorna todas as animatronics que o usuário já coletou, opcionalmente filtradas por raridade.
 */
function getOwnedAnimatronics(userId, pool, userCollections, rarity = 'all') {
  const userCollection = userCollections?.get(userId);
  if (!userCollection || userCollection.size === 0) {
    return [];
  }

  return pool
    .filter((item) => rarity === 'all' || item.rarity === rarity)
    .map((item) => {
      const count = userCollection.get(item.id) ?? 0;
      if (count <= 0) {
        return null;
      }
      return {
        ...item,
        count,
      };
    })
    .filter(Boolean);
}

/**
 * Busca uma animatronic específica apenas entre as que o usuário possui.
 */
function getSummonableItem(userId, idOrName, pool, userCollections) {
  if (!idOrName) {
    return null;
  }

  const normalizedQuery = String(idOrName).trim().toLowerCase();
  const owned = getOwnedAnimatronics(userId, pool, userCollections);

  return (
    owned.find((item) => item.id.toLowerCase() === normalizedQuery) ??
    owned.find((item) => item.name.toLowerCase() === normalizedQuery) ??
    null
  );
}

/**
 * Filtra e pagina as animatronics possuídas pelo usuário para a interface de /summon.
 */
function getSummonView(userId, pool, userCollections, options = {}) {
  const {
    rarity = 'all',
    page = 0,
    pageSize = DEFAULT_PAGE_SIZE,
  } = options;

  const availableRarities = getAvailableRarities(pool);
  const normalizedRarity = availableRarities.includes(rarity) ? rarity : 'all';
  const poolIndexById = new Map(pool.map((item, index) => [item.id, index]));

  const allOwned = getOwnedAnimatronics(userId, pool, userCollections, 'all');
  const ownedInRarity =
    normalizedRarity === 'all'
      ? allOwned
      : allOwned.filter((item) => item.rarity === normalizedRarity);

  const totalItems = ownedInRarity.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(0, page), totalPages - 1);
  const startIndex = currentPage * pageSize;
  const items = ownedInRarity.slice(startIndex, startIndex + pageSize).map((item) => ({
    ...item,
    poolIndex: poolIndexById.get(item.id),
  }));

  const raritySummaries = availableRarities.map((rarityName) => ({
    rarity: rarityName,
    owned: allOwned.filter((item) => item.rarity === rarityName).length,
  }));

  return {
    rarity: normalizedRarity,
    items,
    page: currentPage,
    totalPages,
    pageSize,
    totalItems,
    startIndex,
    totalOwnedOverall: allOwned.length,
    raritySummaries,
  };
}

module.exports = {
  BONUS_LUCK,
  BASE_LUCK,
  COMMON_ICONS_DIR,
  COSMETICS_DIR,
  COSMETIC_CONFIGS,
  DEFAULT_COSMETIC_COST,
  DEFAULT_COSMETIC_LUCK,
  DEFAULT_PAGE_SIZE,
  ICONS_DIR,
  INFO_ICONS_DIR,
  LUCKY_INTERVAL,
  RARITY_CONFIGS,
  TRADE_OFFERS,
  consumeLuckyRollToken,
  countLuckyRolls,
  depositTradeCopies,
  formatAnimatronicName,
  getAvailableRarities,
  getCatalogView,
  getCopyTradeValue,
  getCosmeticLuckBonus,
  getLuckState,
  getLuckyRollStock,
  getOwnedAnimatronics,
  getOwnedCosmetics,
  getRarityTradeValues,
  getSummonView,
  getSummonableItem,
  getTradeView,
  getTradeableAnimatronics,
  loadAnimatronics,
  loadCommonAnimatronics,
  loadCosmetics,
  loadInfoImage,
  purchaseCosmetic,
  recordUserRoll,
  redeemTradeOffer,
  rollAnimatronic,
  rollForUser,
  roundLuck,
};
