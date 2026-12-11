const fs = require('node:fs');
const path = require('node:path');

const ICONS_DIR = path.join(__dirname, 'FNIA_Icons');
const COMMON_ICONS_DIR = path.join(ICONS_DIR, 'Comum');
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
    tierWeight: 85,
    luckAffected: false,
  },
  {
    folder: 'Incomum',
    label: 'Incomum',
    color: 0x2ecc71,
    tierWeight: 15,
    luckAffected: true,
  },
];

/**
 * Formata o nome do arquivo de ícone para exibição amigável.
 * Ex.: "Bonnie_FNIA_1.webp" -> "Bonnie (FNIA 1)"
 */
function formatAnimatronicName(filename) {
  const baseName = path.basename(filename, path.extname(filename));
  const fniaMatch = baseName.match(/^(.+?)_(FNIA_.+)$/i);

  if (fniaMatch) {
    const character = fniaMatch[1].replace(/_/g, ' ');
    const series = fniaMatch[2].replace(/_/g, ' ');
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
 */
function rollForUser(userId, pool, userRollCounts, randomFn = Math.random, userCollections = null) {
  const nextRollNumber = (userRollCounts.get(userId) ?? 0) + 1;
  userRollCounts.set(userId, nextRollNumber);

  const luckState = getLuckState(nextRollNumber);
  const result = rollAnimatronic(pool, { luck: luckState.luck, randomFn });
  const collectionState = recordUserRoll(userId, result, userCollections);

  return {
    ...result,
    ...luckState,
    collectionCount: collectionState.count,
    isNewDiscovery: collectionState.isNew,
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
  DEFAULT_PAGE_SIZE,
  ICONS_DIR,
  LUCKY_INTERVAL,
  RARITY_CONFIGS,
  formatAnimatronicName,
  getAvailableRarities,
  getCatalogView,
  getLuckState,
  getOwnedAnimatronics,
  getSummonView,
  getSummonableItem,
  loadAnimatronics,
  loadCommonAnimatronics,
  recordUserRoll,
  rollAnimatronic,
  rollForUser,
};
