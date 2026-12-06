// Unit tests of parse.js (reading a fuel receipt from its OCR text). Run: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTicket } = require('../app/src/main/assets/www/parse.js');

test('litres x price = amount: the three values are found and checked', () => {
  const r = parseTicket('ESSO\n75001 PARIS\n18/11/2025 14:32\nGAZOLE\n40,00 L x 1,789\nTOTAL 71,56 EUR');
  assert.equal(r.litres, 40);
  assert.equal(r.prix, 1.789);
  assert.equal(r.montant, 71.56);
  assert.equal(r.carburant, 'Gazole');
  assert.equal(r.date, '2025-11-18');
  assert.equal(r.station, 'Esso – 75001 PARIS');
  assert.deepEqual(r.notes, []);
});

test('the triple is found even in messy text', () => {
  const r = parseTicket('SUPER U\nPOMPE 3   SP95-E10\nVOL 30,12\nP.U 1,859 EUR/L\nMONTANT 55,99\nCB **** 1234');
  assert.equal(r.litres, 30.12);
  assert.equal(r.prix, 1.859);
  assert.equal(r.montant, 55.99);
  assert.equal(r.carburant, 'SP95-E10');
  assert.equal(r.station, 'Super U');
});

test('E10 wins over SP95 when both are written', () => {
  assert.equal(parseTicket('SANS PLOMB 95 E10').carburant, 'SP95-E10');
  assert.equal(parseTicket('SP98').carburant, 'SP98');
  assert.equal(parseTicket('DIESEL B7').carburant, 'Gazole');
});

test('TOTAL as the amount is not taken for the TotalEnergies brand', () => {
  const r = parseTicket('STATION DU CENTRE\nGAZOLE\nTOTAL A PAYER 50,00');
  assert.notEqual(r.station, 'TotalEnergies');
  assert.equal(r.station, 'STATION DU CENTRE');
});

test('fallback by labels: the missing value is computed and flagged', () => {
  const r = parseTicket('GAZOLE\nPRIX 1,800\nMONTANT 54,00');
  assert.equal(r.montant, 54);
  assert.equal(r.prix, 1.8);
  assert.equal(r.litres, 30);
  assert.ok(r.notes.includes('litres_calc'));
  assert.ok(r.notes.includes('unverified'));
});

test('a date in the future or an impossible date is not taken', () => {
  assert.equal(parseTicket('31/02/2024').date, null);
  assert.equal(parseTicket('01/01/2099').date, null);
  assert.equal(parseTicket('05.03.24 10:00').date, '2024-03-05');
});

test('nothing is invented from an empty or unrelated text', () => {
  const r = parseTicket('');
  assert.equal(r.litres, null);
  assert.equal(r.montant, null);
  assert.equal(r.prix, null);
  assert.equal(r.carburant, null);
  assert.deepEqual(r.notes, []);
});
