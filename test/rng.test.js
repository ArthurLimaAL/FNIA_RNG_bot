const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  formatAnimatronicName,
  getAvailableRarities,
  getCatalogView,
  getLuckState,
  getOwnedAnimatronics,
  getSummonView,
  getSummonableItem,
  loadAnimatronics,
  loadCommonAnimatronics,
  rollAnimatronic,
  rollForUser,
} = require('../rng');

test('formatAnimatronicName formata nomes de arquivos FNIA corretamente', () => {
  assert.equal(formatAnimatronicName('Bonnie_FNIA_1.webp'), 'Bonnie (FNIA 1)');
  assert.equal(formatAnimatronicName('Ballon_Babe_FNIA_2.webp'), 'Ballon Babe (FNIA 2)');
  assert.equal(formatAnimatronicName('Golden_Freddy_FNIA_1.webp'), 'Golden Freddy (FNIA 1)');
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

test('loadAnimatronics carrega Comum (6) e Incomum (3) com arquivos existentes', () => {
  const pool = loadAnimatronics();
  assert.equal(pool.length, 9);
  assert.deepEqual(getAvailableRarities(pool), ['Comum', 'Incomum']);

  const uncommon = pool.filter((item) => item.rarity === 'Incomum');
  assert.deepEqual(
    uncommon.map((item) => item.name),
    ['Golden Freddy (FNIA 1)', 'Spring Bonnie (FNIA 1)', 'Puppet (FNIA 2)']
  );

  for (const item of pool) {
    assert.equal(fs.existsSync(item.filePath), true);
  }
});

test('rollAnimatronic seleciona itens determinísticos e aplica 2x Lucky na raridade Incomum', () => {
  const pool = loadAnimatronics();

  const first = rollAnimatronic(pool, { luck: 1, randomFn: () => 0 });
  assert.equal(first.name, 'Bonnie (FNIA 1)');
  assert.equal(first.rarity, 'Comum');
  assert.equal(first.chancePercent, 14.17);
  assert.equal(first.oneIn, 7);

  const uncommonNormal = rollAnimatronic(pool, { luck: 1, randomFn: () => 0.99 });
  assert.equal(uncommonNormal.name, 'Puppet (FNIA 2)');
  assert.equal(uncommonNormal.rarity, 'Incomum');
  assert.equal(uncommonNormal.chancePercent, 5);
  assert.equal(uncommonNormal.oneIn, 20);

  const uncommonLucky = rollAnimatronic(pool, { luck: 2, randomFn: () => 0.99 });
  assert.equal(uncommonLucky.name, 'Puppet (FNIA 2)');
  assert.equal(uncommonLucky.rarity, 'Incomum');
  assert.equal(uncommonLucky.chancePercent, 8.7);
  assert.equal(uncommonLucky.oneIn, 12);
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
  assert.equal(allView.totalPages, 3);
  assert.deepEqual(allView.counts, {
    available: 9,
    owned: 2,
    missing: 7,
    overallTotal: 9,
    overallOwned: 2,
  });
  assert.deepEqual(allView.raritySummaries, [
    { rarity: 'Comum', total: 6, owned: 1 },
    { rarity: 'Incomum', total: 3, owned: 1 },
  ]);

  const uncommonMissing = getCatalogView('user-a', pool, userCollections, {
    rarity: 'Incomum',
    filter: 'missing',
    page: 0,
    pageSize: 3,
  });
  assert.deepEqual(
    uncommonMissing.items.map((item) => item.name),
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

  const uncommonOwned = getOwnedAnimatronics('user-a', pool, userCollections, 'Incomum');
  assert.equal(uncommonOwned.length, 1);
  assert.equal(uncommonOwned[0].name, 'Puppet (FNIA 2)');

  const byName = getSummonableItem('user-a', 'bonnie (fnia 1)', pool, userCollections);
  assert.equal(byName.name, 'Bonnie (FNIA 1)');
  assert.equal(byName.count, 2);

  const byId = getSummonableItem('user-a', uncommonOwned[0].id, pool, userCollections);
  assert.equal(byId.name, 'Puppet (FNIA 2)');

  assert.equal(getSummonableItem('user-a', 'Chica (FNIA 1)', pool, userCollections), null);
  assert.equal(getSummonableItem('user-b', 'Bonnie (FNIA 1)', pool, userCollections), null);
});

test('getSummonView navega entre raridades e pagina os itens possuídos com poolIndex válido', () => {
  const pool = loadAnimatronics();
  const userRollCounts = new Map();
  const userCollections = new Map();

  // Dá 4 itens distintos para user-a (3 Comum + 1 Incomum) para testar paginação
  rollForUser('user-a', pool, userRollCounts, () => 0, userCollections); // Bonnie (Comum)
  rollForUser('user-a', pool, userRollCounts, () => 0.2, userCollections); // Chica (Comum)
  rollForUser('user-a', pool, userRollCounts, () => 0.35, userCollections); // Foxy (Comum)
  rollForUser('user-a', pool, userRollCounts, () => 0.99, userCollections); // Puppet (Incomum)

  const allPage1 = getSummonView('user-a', pool, userCollections, {
    rarity: 'all',
    page: 0,
    pageSize: 3,
  });
  assert.equal(allPage1.totalOwnedOverall, 4);
  assert.equal(allPage1.totalPages, 2);
  assert.equal(allPage1.items.length, 3);
  assert.deepEqual(allPage1.raritySummaries, [
    { rarity: 'Comum', owned: 3 },
    { rarity: 'Incomum', owned: 1 },
  ]);

  const allPage2 = getSummonView('user-a', pool, userCollections, {
    rarity: 'all',
    page: 1,
    pageSize: 3,
  });
  assert.equal(allPage2.items.length, 1);
  assert.equal(allPage2.items[0].name, 'Puppet (FNIA 2)');
  assert.equal(pool[allPage2.items[0].poolIndex].id, allPage2.items[0].id);

  const uncommonOnly = getSummonView('user-a', pool, userCollections, {
    rarity: 'Incomum',
    page: 0,
    pageSize: 3,
  });
  assert.equal(uncommonOnly.totalItems, 1);
  assert.equal(uncommonOnly.items[0].name, 'Puppet (FNIA 2)');
});
