const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  TRADE_OFFERS,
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
  redeemTradeOffer,
  rollAnimatronic,
  rollForUser,
} = require('../rng');

test('formatAnimatronicName formata nomes de arquivos FNIA e Convention UL corretamente', () => {
  assert.equal(formatAnimatronicName('Bonnie_FNIA_1.webp'), 'Bonnie (FNIA 1)');
  assert.equal(formatAnimatronicName('Ballon_Babe_FNIA_2.webp'), 'Ballon Babe (FNIA 2)');
  assert.equal(formatAnimatronicName('Freddy_FNIA_Convention.webp'), 'Freddy (FNIA Convention)');
  assert.equal(formatAnimatronicName('Phone_Girl_Convention UL.webp'), 'Phone Girl (Convention UL)');
  assert.equal(formatAnimatronicName('Custom_Name.png'), 'Custom Name');
});

test('loadCommonAnimatronics carrega as 6 animatronics comuns com arquivos existentes', () => {
  const pool = loadCommonAnimatronics();
  assert.equal(pool.length, 6);

  const names = pool.map((item) => item.name);
  assert.deepEqual(names, [
    'Bonnie (FNIA 1)',
    'Chica (FNIA 1)',
    'Foxy (FNIA 1)',
    'Freddy (FNIA 1)',
    'Mangle (FNIA 1)',
    'Ballon Babe (FNIA 2)',
  ]);

  for (const item of pool) {
    assert.equal(item.rarity, 'Comum');
    assert.equal(fs.existsSync(item.filePath), true);
  }
});

test('loadAnimatronics carrega Comum (6), Incomum (2) e Raro (3) com arquivos existentes', () => {
  const pool = loadAnimatronics();
  assert.equal(pool.length, 11);
  assert.deepEqual(getAvailableRarities(pool), ['Comum', 'Incomum', 'Raro']);

  const uncommon = pool.filter((item) => item.rarity === 'Incomum');
  assert.deepEqual(
    uncommon.map((item) => item.name),
    ['Puppet (FNIA 2)', 'Freddy (FNIA Convention)']
  );

  const rare = pool.filter((item) => item.rarity === 'Raro');
  assert.deepEqual(
    rare.map((item) => item.name),
    ['Golden Freddy (FNIA 1)', 'Spring Bonnie (FNIA 1)', 'Phone Girl (Convention UL)']
  );

  for (const item of pool) {
    assert.equal(fs.existsSync(item.filePath), true);
  }
});

test('rollAnimatronic calcula chances de Comum, Incomum e Raro com 1x e 2x Lucky', () => {
  const pool = loadAnimatronics();

  const common = rollAnimatronic(pool, { luck: 1, randomFn: () => 0 });
  assert.equal(common.name, 'Bonnie (FNIA 1)');
  assert.equal(common.rarity, 'Comum');
  assert.equal(common.chancePercent, 13.33);
  assert.equal(common.oneIn, 8);

  const uncommonNormal = rollAnimatronic(pool, { luck: 1, randomFn: () => 0.85 });
  assert.equal(uncommonNormal.name, 'Puppet (FNIA 2)');
  assert.equal(uncommonNormal.rarity, 'Incomum');
  assert.equal(uncommonNormal.chancePercent, 7.5);
  assert.equal(uncommonNormal.oneIn, 13);

  const rareNormal = rollAnimatronic(pool, { luck: 1, randomFn: () => 0.99 });
  assert.equal(rareNormal.name, 'Phone Girl (Convention UL)');
  assert.equal(rareNormal.rarity, 'Raro');
  assert.equal(rareNormal.chancePercent, 1.67);
  assert.equal(rareNormal.oneIn, 60);

  const rareLucky = rollAnimatronic(pool, { luck: 2, randomFn: () => 0.99 });
  assert.equal(rareLucky.name, 'Phone Girl (Convention UL)');
  assert.equal(rareLucky.rarity, 'Raro');
  assert.equal(rareLucky.chancePercent, 2.78);
  assert.equal(rareLucky.oneIn, 36);
});

test('getLuckState alterna para 2x a cada 10 giros e volta para 1x no seguinte', () => {
  assert.deepEqual(getLuckState(1), {
    rollNumber: 1,
    cyclePosition: 1,
    cycleLength: 10,
    luck: 1,
    isLuckyRoll: false,
    nextIsLucky: false,
  });

  assert.deepEqual(getLuckState(9), {
    rollNumber: 9,
    cyclePosition: 9,
    cycleLength: 10,
    luck: 1,
    isLuckyRoll: false,
    nextIsLucky: true,
  });

  assert.deepEqual(getLuckState(10), {
    rollNumber: 10,
    cyclePosition: 10,
    cycleLength: 10,
    luck: 2,
    isLuckyRoll: true,
    nextIsLucky: false,
  });

  assert.deepEqual(getLuckState(11), {
    rollNumber: 11,
    cyclePosition: 1,
    cycleLength: 10,
    luck: 1,
    isLuckyRoll: false,
    nextIsLucky: false,
  });
});

test('rollForUser acompanha o ciclo de 10 giros e registra coleção por usuário', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();

  for (let i = 1; i <= 9; i += 1) {
    const roll = rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
    assert.equal(roll.luck, 1);
    assert.equal(roll.isLuckyRoll, false);
    assert.equal(roll.cyclePosition, i);
    assert.equal(roll.isNewDiscovery, i === 1);
    assert.equal(roll.collectionCount, i);
  }

  const tenthRoll = rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  assert.equal(tenthRoll.luck, 2);
  assert.equal(tenthRoll.isLuckyRoll, true);
  assert.equal(tenthRoll.cyclePosition, 10);
  assert.equal(tenthRoll.collectionCount, 10);

  const eleventhRoll = rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  assert.equal(eleventhRoll.luck, 1);
  assert.equal(eleventhRoll.isLuckyRoll, false);
  assert.equal(eleventhRoll.cyclePosition, 1);

  const otherUserRoll = rollForUser('user-b', pool, userRollCounts, () => 0, userCollections);
  assert.equal(otherUserRoll.luck, 1);
  assert.equal(otherUserRoll.cyclePosition, 1);
  assert.equal(otherUserRoll.isNewDiscovery, true);
  assert.equal(otherUserRoll.collectionCount, 1);
});

test('getCatalogView filtra disponíveis, possuídas e faltantes por raridade e paginação', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();

  rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  rollForUser('user-a', pool, userRollCounts, () => 0.99, userCollections);

  const allView = getCatalogView('user-a', pool, userCollections, {
    rarity: 'all',
    filter: 'all',
    page: 0,
    pageSize: 3,
  });
  assert.equal(allView.totalPages, 4);
  assert.deepEqual(allView.counts, {
    available: 11,
    owned: 2,
    missing: 9,
    overallTotal: 11,
    overallOwned: 2,
  });
  assert.deepEqual(allView.raritySummaries, [
    { rarity: 'Comum', total: 6, owned: 1 },
    { rarity: 'Incomum', total: 2, owned: 0 },
    { rarity: 'Raro', total: 3, owned: 1 },
  ]);

  const rareMissing = getCatalogView('user-a', pool, userCollections, {
    rarity: 'Raro',
    filter: 'missing',
    page: 0,
    pageSize: 3,
  });
  assert.deepEqual(
    rareMissing.items.map((item) => item.name),
    ['Golden Freddy (FNIA 1)', 'Spring Bonnie (FNIA 1)']
  );
});

test('getOwnedAnimatronics e getSummonableItem permitem sumonar apenas animatronics possuídas', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();

  assert.deepEqual(getOwnedAnimatronics('user-a', pool, userCollections), []);
  assert.equal(getSummonableItem('user-a', 'Bonnie (FNIA 1)', pool, userCollections), null);

  rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  rollForUser('user-a', pool, userRollCounts, () => 0.99, userCollections);

  const allOwned = getOwnedAnimatronics('user-a', pool, userCollections);
  assert.equal(allOwned.length, 2);
  assert.equal(allOwned[0].name, 'Bonnie (FNIA 1)');
  assert.equal(allOwned[0].count, 2);

  const rareOwned = getOwnedAnimatronics('user-a', pool, userCollections, 'Raro');
  assert.equal(rareOwned.length, 1);
  assert.equal(rareOwned[0].name, 'Phone Girl (Convention UL)');

  const byName = getSummonableItem('user-a', 'bonnie (fnia 1)', pool, userCollections);
  assert.equal(byName.name, 'Bonnie (FNIA 1)');
  assert.equal(byName.count, 2);

  const byId = getSummonableItem('user-a', rareOwned[0].id, pool, userCollections);
  assert.equal(byId.name, 'Phone Girl (Convention UL)');

  assert.equal(getSummonableItem('user-a', 'Chica (FNIA 1)', pool, userCollections), null);
  assert.equal(getSummonableItem('user-b', 'Bonnie (FNIA 1)', pool, userCollections), null);
});

test('getSummonView navega entre raridades e pagina os itens possuídos com poolIndex válido', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();

  rollForUser('user-a', pool, userRollCounts, () => 0, userCollections); // Bonnie (Comum)
  rollForUser('user-a', pool, userRollCounts, () => 0.2, userCollections); // Chica (Comum)
  rollForUser('user-a', pool, userRollCounts, () => 0.85, userCollections); // Puppet (Incomum)
  rollForUser('user-a', pool, userRollCounts, () => 0.99, userCollections); // Phone Girl (Raro)

  const allPage1 = getSummonView('user-a', pool, userCollections, {
    rarity: 'all',
    page: 0,
    pageSize: 3,
  });
  assert.equal(allPage1.totalOwnedOverall, 4);
  assert.equal(allPage1.totalPages, 2);
  assert.equal(allPage1.items.length, 3);
  assert.deepEqual(allPage1.raritySummaries, [
    { rarity: 'Comum', owned: 2 },
    { rarity: 'Incomum', owned: 1 },
    { rarity: 'Raro', owned: 1 },
  ]);

  const allPage2 = getSummonView('user-a', pool, userCollections, {
    rarity: 'all',
    page: 1,
    pageSize: 3,
  });
  assert.equal(allPage2.items.length, 1);
  assert.equal(allPage2.items[0].name, 'Phone Girl (Convention UL)');
  assert.equal(pool[allPage2.items[0].poolIndex].id, allPage2.items[0].id);

  const rareOnly = getSummonView('user-a', pool, userCollections, {
    rarity: 'Raro',
    page: 0,
    pageSize: 3,
  });
  assert.equal(rareOnly.totalItems, 1);
  assert.equal(rareOnly.items[0].name, 'Phone Girl (Convention UL)');
});

test('getRarityTradeValues e getCopyTradeValue valorizam Comum < Incomum < Raro', () => {
  assert.deepEqual(getRarityTradeValues(), [
    { rarity: 'Comum', value: 1 },
    { rarity: 'Incomum', value: 5 },
    { rarity: 'Raro', value: 20 },
  ]);

  assert.equal(getCopyTradeValue({ rarity: 'Comum' }), 1);
  assert.equal(getCopyTradeValue({ rarity: 'Incomum' }), 5);
  assert.equal(getCopyTradeValue({ rarity: 'Raro' }), 20);
  assert.equal(getCopyTradeValue({ rarity: 'Desconhecida' }), 1);
  assert.equal(getCopyTradeValue(null), 1);
});

test('TRADE_OFFERS mantém a progressão de custo balanceada por multiplicador', () => {
  const cheapestByLuck = new Map();
  for (const offer of TRADE_OFFERS) {
    assert.equal(offer.rolls > 0, true);
    assert.equal(offer.luck > 1, true);
    const perRollCost = offer.cost / offer.rolls;
    const cheapest = cheapestByLuck.get(offer.luck);
    if (cheapest === undefined || perRollCost < cheapest) {
      cheapestByLuck.set(offer.luck, perRollCost);
    }
  }

  const luckSteps = [...cheapestByLuck.keys()].sort((a, b) => a - b);
  assert.deepEqual(luckSteps, [1.5, 2, 2.5, 3, 4, 5]);

  // Cada passo de Lucky precisa custar proporcionalmente mais caro que o anterior.
  for (let index = 1; index < luckSteps.length; index += 1) {
    const previousCost = cheapestByLuck.get(luckSteps[index - 1]);
    const currentCost = cheapestByLuck.get(luckSteps[index]);
    assert.equal(currentCost > previousCost, true);
    assert.equal(currentCost / previousCost > 1.4, true);
  }

  // Um Lucky Roll 5x exige pelo menos 100 cópias comuns acumuladas.
  const bestLuckCost = cheapestByLuck.get(5);
  assert.equal(bestLuckCost >= 100, true);

  // Pacotes com mais rolls saem mais baratos por roll do que comprar um por vez.
  const singleRoll = TRADE_OFFERS.find((offer) => offer.id === 'lucky_1_5x_1');
  const tripleRoll = TRADE_OFFERS.find((offer) => offer.id === 'lucky_1_5x_3');
  assert.equal(tripleRoll.cost / tripleRoll.rolls < singleRoll.cost, true);
});

test('getTradeableAnimatronics lista apenas cópias extras preservando a última', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();

  for (let i = 0; i < 3; i += 1) {
    rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  }
  rollForUser('user-a', pool, userRollCounts, () => 0.99, userCollections);

  const tradeable = getTradeableAnimatronics('user-a', pool, userCollections);
  assert.equal(tradeable.length, 1);
  assert.equal(tradeable[0].name, 'Bonnie (FNIA 1)');
  assert.equal(tradeable[0].count, 3);
  assert.equal(tradeable[0].tradable, 2);
  assert.equal(tradeable[0].copyValue, 1);
  assert.equal(tradeable[0].tradableValue, 2);

  assert.deepEqual(getTradeableAnimatronics('user-b', pool, userCollections), []);
});

test('depositTradeCopies credita pontos, mantém 1 cópia e recusa quantidade inválida', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();
  const userTradePoints = new Map();

  for (let i = 0; i < 5; i += 1) {
    rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  }

  const bonnie = getOwnedAnimatronics('user-a', pool, userCollections)[0];
  assert.equal(bonnie.count, 5);

  const tooMany = depositTradeCopies('user-a', bonnie.id, 5, pool, userCollections, userTradePoints);
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.reason, 'not-enough-copies');
  assert.equal(tooMany.tradable, 4);
  assert.equal(userTradePoints.get('user-a'), undefined);

  const result = depositTradeCopies('user-a', bonnie.id, 3, pool, userCollections, userTradePoints);
  assert.equal(result.ok, true);
  assert.equal(result.quantity, 3);
  assert.equal(result.pointsGained, 3);
  assert.equal(result.totalPoints, 3);
  assert.equal(result.remainingCount, 2);
  assert.equal(userCollections.get('user-a').get(bonnie.id), 2);

  const invalid = depositTradeCopies('user-a', bonnie.id, 0, pool, userCollections, userTradePoints);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.reason, 'invalid-quantity');

  const notOwned = depositTradeCopies('user-b', bonnie.id, 1, pool, userCollections, userTradePoints);
  assert.equal(notOwned.ok, false);
  assert.equal(notOwned.reason, 'not-owned');
});

test('redeemTradeOffer desconta pontos, agrupa Lucky Rolls iguais e recusa saldo insuficiente', () => {
  const userTradePoints = new Map([['user-a', 60]]);
  const userLuckyRolls = new Map();

  const poor = redeemTradeOffer('user-a', 'lucky_5x_1', userTradePoints, userLuckyRolls);
  assert.equal(poor.ok, false);
  assert.equal(poor.reason, 'not-enough-points');
  assert.equal(poor.missingPoints, 80);

  const first = redeemTradeOffer('user-a', 'lucky_1_5x_1', userTradePoints, userLuckyRolls);
  assert.equal(first.ok, true);
  assert.equal(first.remainingPoints, 50);

  const second = redeemTradeOffer('user-a', 'lucky_1_5x_1', userTradePoints, userLuckyRolls);
  assert.equal(second.ok, true);
  assert.equal(second.remainingPoints, 40);

  assert.deepEqual(getLuckyRollStock(userLuckyRolls, 'user-a'), [{ luck: 1.5, rolls: 2 }]);
  assert.equal(countLuckyRolls(userLuckyRolls, 'user-a'), 2);

  const unknown = redeemTradeOffer('user-a', 'inexistente', userTradePoints, userLuckyRolls);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, 'unknown-offer');
});

test('rollForUser consome Lucky Roll guardado apenas quando ele melhora o giro', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();
  const userLuckyRolls = new Map([['user-a', [{ luck: 2, rolls: 1 }]]]);

  const boosted = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0.99,
    userCollections,
    userLuckyRolls
  );
  assert.equal(boosted.usedLuckyRoll, true);
  assert.equal(boosted.luck, 2);
  assert.equal(boosted.isLuckyRoll, false);
  assert.equal(boosted.rarity, 'Raro');
  assert.deepEqual(getLuckyRollStock(userLuckyRolls, 'user-a'), []);

  const normal = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0.99,
    userCollections,
    userLuckyRolls
  );
  assert.equal(normal.usedLuckyRoll, false);
  assert.equal(normal.luck, 1);
});

test('rollForUser não desperdiça Lucky Roll fraco contra o bônus de 10º giro', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map([['user-a', 9]]);
  const userCollections = new Map();
  const userLuckyRolls = new Map([['user-a', [{ luck: 1.5, rolls: 1 }]]]);

  const tenth = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0,
    userCollections,
    userLuckyRolls
  );
  assert.equal(tenth.isLuckyRoll, true);
  assert.equal(tenth.usedLuckyRoll, false);
  assert.equal(tenth.luck, 2);
  assert.deepEqual(getLuckyRollStock(userLuckyRolls, 'user-a'), [{ luck: 1.5, rolls: 1 }]);

  const eleventh = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0,
    userCollections,
    userLuckyRolls
  );
  assert.equal(eleventh.usedLuckyRoll, true);
  assert.equal(eleventh.luck, 1.5);
  assert.deepEqual(getLuckyRollStock(userLuckyRolls, 'user-a'), []);
});

test('getTradeView expõe pontos, estoque, cópias extras e ofertas com acessibilidade', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();
  const userTradePoints = new Map([['user-a', 20]]);
  const userLuckyRolls = new Map([['user-a', [{ luck: 2, rolls: 1 }]]]);

  for (let i = 0; i < 3; i += 1) {
    rollForUser('user-a', pool, userRollCounts, () => 0, userCollections);
  }

  const emptySelection = getTradeView(
    'user-a',
    pool,
    userCollections,
    userTradePoints,
    userLuckyRolls
  );
  assert.equal(emptySelection.points, 20);
  assert.equal(emptySelection.totalLuckyRolls, 1);
  assert.equal(emptySelection.selected, null);
  assert.equal(emptySelection.tradeable.length, 1);
  assert.equal(emptySelection.offers.find((offer) => offer.id === 'lucky_1_5x_1').affordable, true);
  assert.equal(emptySelection.offers.find((offer) => offer.id === 'lucky_5x_1').affordable, false);
  assert.equal(emptySelection.offers.find((offer) => offer.id === 'lucky_5x_1').missingPoints, 120);

  const bonnieIndex = pool.findIndex((item) => item.id === emptySelection.tradeable[0].id);
  const withSelection = getTradeView(
    'user-a',
    pool,
    userCollections,
    userTradePoints,
    userLuckyRolls,
    { poolIndex: bonnieIndex }
  );
  assert.equal(withSelection.selected.name, 'Bonnie (FNIA 1)');
  assert.equal(withSelection.selected.tradable, 2);
  assert.equal(withSelection.selectedPoolIndex, bonnieIndex);
});

test('loadCosmetics carrega Bonnet e Helpy da pasta Cosmetic com bônus e custo configurados', () => {
  const cosmetics = loadCosmetics();
  assert.equal(cosmetics.length, 2);
  assert.deepEqual(
    cosmetics.map((cosmetic) => cosmetic.name),
    ['Bonnet', 'Helpy']
  );

  const bonnet = cosmetics.find((cosmetic) => cosmetic.name === 'Bonnet');
  assert.equal(bonnet.id, 'cosmetic:bonnet');
  assert.equal(bonnet.luckBonus, 0.25);
  assert.equal(bonnet.cost, 50);
  assert.equal(fs.existsSync(bonnet.filePath), true);

  const helpy = cosmetics.find((cosmetic) => cosmetic.name === 'Helpy');
  assert.equal(helpy.luckBonus, 0.35);
  assert.equal(helpy.cost, 75);
  assert.equal(fs.existsSync(helpy.filePath), true);

  // O total dos dois cosméticos precisa ser atingível sem farmar por muito tempo.
  const totalLuck = bonnet.luckBonus + helpy.luckBonus;
  const totalCost = bonnet.cost + helpy.cost;
  assert.equal(totalLuck, 0.6);
  assert.equal(totalCost <= 150, true);
});

test('purchaseCosmetic compra uma vez, desconta pontos e soma o bônus dos cosméticos', () => {
  const cosmetics = loadCosmetics();
  const bonnet = cosmetics.find((cosmetic) => cosmetic.name === 'Bonnet');
  const helpy = cosmetics.find((cosmetic) => cosmetic.name === 'Helpy');
  const userTradePoints = new Map([['user-a', 100]]);
  const userCosmetics = new Map();

  const first = purchaseCosmetic('user-a', bonnet.id, cosmetics, userTradePoints, userCosmetics);
  assert.equal(first.ok, true);
  assert.equal(first.remainingPoints, 50);
  assert.equal(first.luckBonus, 0.25);
  assert.deepEqual(
    getOwnedCosmetics('user-a', cosmetics, userCosmetics).map((cosmetic) => cosmetic.name),
    ['Bonnet']
  );
  assert.equal(getCosmeticLuckBonus('user-a', cosmetics, userCosmetics), 0.25);

  const again = purchaseCosmetic('user-a', bonnet.id, cosmetics, userTradePoints, userCosmetics);
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'already-owned');
  assert.equal(userTradePoints.get('user-a'), 50);

  const poor = purchaseCosmetic('user-a', helpy.id, cosmetics, userTradePoints, userCosmetics);
  assert.equal(poor.ok, false);
  assert.equal(poor.reason, 'not-enough-points');
  assert.equal(poor.missingPoints, 25);

  userTradePoints.set('user-a', 75);
  const second = purchaseCosmetic('user-a', helpy.id, cosmetics, userTradePoints, userCosmetics);
  assert.equal(second.ok, true);
  assert.equal(second.luckBonus, 0.6);
  assert.equal(userTradePoints.get('user-a'), 0);

  const unknown = purchaseCosmetic(
    'user-a',
    'cosmetic:inexistente',
    cosmetics,
    userTradePoints,
    userCosmetics
  );
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, 'unknown-cosmetic');
});

test('rollForUser soma o bônus permanente dos cosméticos ao Lucky de cada giro', () => {
  const pool = loadAnimatronics();
  const cosmetics = loadCosmetics();
  const userRollCounts = new Map();
  const userCollections = new Map();
  const userTradePoints = new Map([['user-a', 200]]);
  const userCosmetics = new Map();

  const withoutCosmetics = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0,
    userCollections,
    null,
    cosmetics,
    userCosmetics
  );
  assert.equal(withoutCosmetics.cosmeticLuck, 0);
  assert.equal(withoutCosmetics.luck, 1);

  for (const cosmetic of cosmetics) {
    purchaseCosmetic('user-a', cosmetic.id, cosmetics, userTradePoints, userCosmetics);
  }

  const boosted = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0,
    userCollections,
    null,
    cosmetics,
    userCosmetics
  );
  assert.equal(boosted.cosmeticLuck, 0.6);
  assert.equal(boosted.luck, 1.6);
  assert.equal(boosted.usedLuckyRoll, false);
  assert.equal(boosted.isLuckyRoll, false);

  // 10º giro soma o bônus do ciclo com o bônus dos cosméticos.
  while ((userRollCounts.get('user-a') ?? 0) < 9) {
    rollForUser('user-a', pool, userRollCounts, () => 0, userCollections, null, cosmetics, userCosmetics);
  }
  const tenth = rollForUser(
    'user-a',
    pool,
    userRollCounts,
    () => 0,
    userCollections,
    null,
    cosmetics,
    userCosmetics
  );
  assert.equal(tenth.isLuckyRoll, true);
  assert.equal(tenth.cosmeticLuck, 0.6);
  assert.equal(tenth.luck, 2.6);
});

test('getTradeView expõe cosméticos com bônus, preço e estado de compra', () => {
  const cosmetics = loadCosmetics();
  const userTradePoints = new Map([['user-a', 60]]);
  const userCosmetics = new Map();

  const view = getTradeView('user-a', [], new Map(), userTradePoints, new Map(), {
    cosmeticsPool: cosmetics,
    userCosmetics,
  });

  assert.equal(view.cosmetics.length, 2);
  assert.deepEqual(view.ownedCosmetics, []);
  assert.equal(view.cosmeticLuckBonus, 0);

  const bonnet = view.cosmetics.find((cosmetic) => cosmetic.name === 'Bonnet');
  assert.equal(bonnet.owned, false);
  assert.equal(bonnet.affordable, true);
  assert.equal(bonnet.missingPoints, 0);

  const helpy = view.cosmetics.find((cosmetic) => cosmetic.name === 'Helpy');
  assert.equal(helpy.affordable, false);
  assert.equal(helpy.missingPoints, 15);

  purchaseCosmetic('user-a', bonnet.id, cosmetics, userTradePoints, userCosmetics);

  const afterPurchase = getTradeView('user-a', [], new Map(), userTradePoints, new Map(), {
    cosmeticsPool: cosmetics,
    userCosmetics,
  });
  assert.equal(afterPurchase.points, 10);
  assert.equal(afterPurchase.cosmeticLuckBonus, 0.25);
  assert.equal(afterPurchase.ownedCosmetics.length, 1);
  assert.equal(
    afterPurchase.cosmetics.find((cosmetic) => cosmetic.name === 'Bonnet').owned,
    true
  );
});

test('loadInfoImage encontra a imagem de apresentação de Icon_Info', () => {
  const image = loadInfoImage();
  assert.equal(Boolean(image), true);
  assert.equal(fs.existsSync(image.filePath), true);
  assert.equal(image.filePath.endsWith('Info_Image.jpg'), true);
  assert.equal(image.attachmentName, 'Info_Image.jpg');

  assert.equal(loadInfoImage('c:/pasta/inexistente'), null);
});
