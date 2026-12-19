/*
 * Konso — the data model: format of the user's data, cleaning, dates, service reminder.
 *
 * Pure functions only (no page, no translation, no units): app.js uses them through
 * window.KonsoModel, and the tests (test/*.test.js) load this file in Node (module.exports).
 *
 * Data format (also the format of konso.json, version 2):
 *   cars: [{id, name, fuel, svcKm, svcDone, price, buyKm, ins, insPer}]
 *         fuel = usual fuel type, svcKm = service interval in km,
 *         svcDone = date of the last service confirmed from the banner,
 *         optional "advanced options" of the garage (0 = not given): price = purchase price,
 *         buyKm = odometer at purchase in km, ins = insurance price, paid per insPer ('y' year, 'm' month)
 *   cur:  id of the selected car
 *   fuel: fill-ups  [{id, car, d: date, k: km since the previous fill-up, l: litres, e: amount, c: fuel type, s: station}]
 *   buys: purchases [{id, car, d: date, e: amount, c: category, n: description, k: odometer in km, s: shop}]
 *   plan: the car the user wants to buy (Stats, "Buying a new car"), see planDefault()
 *   stations: followed stations (Stations tab) [{id: number of the official feed, adr, ville, cp, lat, lon,
 *             h: {fuel name of the feed (e10, gazole...): [[date "YYYY-MM-DDTHH:MM", price per litre]]}}]
 * Lists are kept sorted from the most recent date. Distances are always in km, volumes in litres.
 */
(function (root) {
  // Fuel types and purchase categories, as written in the data file. They are French words because
  // the first versions were French-only; they never change with the language (app.js translates
  // them for display). Never rename them: existing files would lose their meaning.
  // In i18n.js, "catN" is the label of CATV[N]: new categories must be added at the end.
  const FUELV = ['SP95-E10', 'SP95', 'SP98', 'E85', 'GPL', 'Gazole'];
  const CATV = [
    'Huile moteur',
    'Huile boîte / pont',
    'Filtres',
    'Freinage',
    'Suspension / train roulant',
    'Pneus',
    'Liquides',
    'Électricité / éclairage',
    'Pièces moteur',
    'Carrosserie',
    'Outillage',
    'Autre',
    'Entretien / révision',
  ];
  // A purchase in this category counts as a service (resets the service reminder).
  const SVC_CAT = 'Entretien / révision';
  // Fuel names of the official French price feed, as kept in the followed stations.
  const FEED_FUELS = ['e10', 'sp95', 'sp98', 'e85', 'gplc', 'gazole'];

  // ==============================================================================================
  // Dates
  // ==============================================================================================

  // A date as YYYY-MM-DD in local time (toISOString would give the UTC date, i.e. yesterday just
  // after midnight).
  function isoDay(d) {
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  // Today as YYYY-MM-DD (local time).
  const today = () => isoDay(new Date());
  // The date n days before today, as YYYY-MM-DD.
  function daysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return isoDay(d);
  }
  // Same date one year later (29 February becomes 1 March).
  function addYear(d) {
    const [y, m, j] = d.split('-').map(Number);
    return new Date(Date.UTC(y + 1, m - 1, j)).toISOString().slice(0, 10);
  }
  // Sort order of the fill-ups and purchases: most recent date first, then most recent entry first.
  const byDate = (a, b) => b.d.localeCompare(a.d) || b.id - a.id;

  // ==============================================================================================
  // Cleaning the data
  // ==============================================================================================

  // The car the user wants to buy, empty. price, ins (paid per insPer), cons in L/100 km, fuel = price
  // of a litre, withBuys = count the purchases of the current car, resale = resale price of the
  // current car (typed by the user, 0 = none). km (per year, in km) is null while the user keeps the
  // value suggested by the app (from the fill-ups).
  const planDefault = () => ({
    price: 0,
    ins: 0,
    insPer: 'y',
    cons: 0,
    fuel: 0,
    withBuys: false,
    km: null,
    resale: 0,
  });
  // Empty data: one car without a name (shown as "My car" in the user's language).
  const emptyData = () => ({
    cars: [{ id: 'c1', name: '', fuel: 'SP95-E10' }],
    cur: 'c1',
    fuel: [],
    buys: [],
    plan: planDefault(),
    stations: [],
  });
  // Does d look like Konso data? (norm() then cleans it.)
  function validData(d) {
    return !!d && Array.isArray(d.fuel) && Array.isArray(d.buys);
  }
  // Service interval of a car, in km (10,000 km by default).
  const svcEvery = c => {
    const v = +c.svcKm;
    return v >= 100 && v <= 170000 ? v : 10000;
  };

  // Clean data coming from a file, an import or localStorage: types checked, texts cut to a maximum
  // length, unusable lines dropped, unique ids. Accepts the old format (without cars) and attaches every
  // line to an existing car.
  function norm(d) {
    const num = v => {
      v = +v;
      return isFinite(v) ? v : 0;
    };
    const str = (v, n) => String(v == null ? '' : v).slice(0, n);
    const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : today());
    const arr = v => (Array.isArray(v) ? v : []).filter(x => x && typeof x === 'object');
    const seen = new Set();
    let auto = Date.now();
    const uid = v => {
      let id = num(v);
      while (!(id > 0) || seen.has(id)) id = ++auto;
      seen.add(id);
      return id;
    };
    let cars = arr(d.cars)
      .map(c => ({
        id: str(c.id, 40),
        name: str(c.name, 40).trim(),
        fuel: str(c.fuel, 20),
        svcKm: svcEvery(c),
        svcDone: /^\d{4}-\d{2}-\d{2}$/.test(c.svcDone) ? c.svcDone : '',
        price: Math.max(0, num(c.price)),
        buyKm: Math.max(0, num(c.buyKm)),
        ins: Math.max(0, num(c.ins)),
        insPer: c.insPer === 'm' ? 'm' : 'y',
      }))
      .filter(c => c.id);
    cars = cars.filter((c, i) => cars.findIndex(x => x.id === c.id) === i);
    if (!cars.length) cars = emptyData().cars;
    const ids = new Set(cars.map(c => c.id)),
      car = v => (ids.has(v) ? v : cars[0].id);
    const fuel = arr(d.fuel)
      .map(x => ({
        id: uid(x.id),
        car: car(x.car),
        d: day(x.d),
        k: num(x.k),
        l: num(x.l),
        e: num(x.e),
        c: str(x.c, 40),
        s: str(x.s, 80),
      }))
      .filter(x => x.k > 0 && x.l > 0 && x.e > 0)
      .sort(byDate);
    const buys = arr(d.buys)
      .map(x => ({
        id: uid(x.id),
        car: car(x.car),
        d: day(x.d),
        e: num(x.e),
        c: str(x.c, 60),
        n: str(x.n, 120),
        k: Math.max(0, num(x.k)),
        s: str(x.s, 80),
      }))
      .filter(x => x.e > 0)
      .sort(byDate);
    return { cars, cur: car(d.cur), fuel, buys, plan: normPlan(d.plan), stations: normStations(d.stations) };
  }
  // Clean the followed stations: a positive number id (once), texts cut to a maximum length, the
  // position if valid (lat, lon), and for each fuel the valid [date, price] pairs, oldest first, at
  // most 400.
  function normStations(list) {
    const seen = new Set();
    const t = (v, n) => String(v == null ? '' : v).slice(0, n);
    return (Array.isArray(list) ? list : [])
      .filter(x => x && typeof x === 'object' && +x.id > 0 && !seen.has(+x.id) && seen.add(+x.id))
      .map(x => {
        const h = {};
        for (const f of FEED_FUELS) {
          const pts = (Array.isArray(x.h && x.h[f]) ? x.h[f] : [])
            .filter(p => Array.isArray(p) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p[0]) && +p[1] > 0)
            .map(p => [p[0], +p[1]])
            .sort((a, b) => a[0].localeCompare(b[0]))
            .slice(-400);
          if (pts.length) h[f] = pts;
        }
        const st = { id: +x.id, adr: t(x.adr, 120), ville: t(x.ville, 80), cp: t(x.cp, 5), h };
        // position (stations map), kept when it is a valid latitude / longitude
        if (typeof x.lat === 'number' && typeof x.lon === 'number' && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180) {
          st.lat = +x.lat;
          st.lon = +x.lon;
        }
        return st;
      });
  }
  // Clean the "Buying a new car" data (planDefault() if missing): numbers >= 0, km null when not
  // typed by the user.
  function normPlan(p) {
    p = p && typeof p === 'object' ? p : {};
    const pos = v => (isFinite(+v) && +v > 0 ? +v : 0),
      opt = v => (v === null || v === undefined || v === '' || !isFinite(+v) || +v < 0 ? null : +v);
    return {
      price: pos(p.price),
      ins: pos(p.ins),
      insPer: p.insPer === 'm' ? 'm' : 'y',
      cons: pos(p.cons),
      fuel: pos(p.fuel),
      withBuys: p.withBuys === true,
      km: opt(p.km),
      resale: pos(p.resale),
    };
  }

  // ==============================================================================================
  // Service reminder
  // ==============================================================================================

  // Service reminder status of car c in data S, or null if there is nothing to compute (no
  // fill-up, no service). A service is advised every year or every N km, whichever comes first.
  // - ref:   date of the last service (or of the first fill-up when no service was ever recorded: start = true)
  // - km:    distance driven since ref (sum of the fill-up distances after that date)
  // - next:  ref + 1 year;  left: km remaining before the interval
  // - due:   true when the interval (overKm) or the year (overDate) is reached
  function svcStatus(S, c, now = today()) {
    const every = svcEvery(c),
      svc = S.buys.find(b => b.car === c.id && b.c === SVC_CAT),
      fills = S.fuel.filter(f => f.car === c.id);
    // Reference: the most recent of the service confirmed from the banner and the last service purchase.
    let ref = svc ? svc.d : '',
      start = false,
      km;
    if (c.svcDone && c.svcDone > ref) ref = c.svcDone;
    if (ref) km = fills.filter(f => f.d > ref).reduce((a, f) => a + f.k, 0);
    else if (fills.length) {
      start = true;
      ref = fills[fills.length - 1].d;
      km = fills.slice(0, -1).reduce((a, f) => a + f.k, 0);
    } else return null;
    const next = addYear(ref),
      overKm = km >= every,
      overDate = now >= next;
    return { ref, start, km, every, next, left: Math.max(0, every - km), overKm, overDate, due: overKm || overDate };
  }

  // Export: window.KonsoModel in the app, module.exports in Node.
  const api = {
    FUELV,
    CATV,
    SVC_CAT,
    FEED_FUELS,
    isoDay,
    today,
    daysAgo,
    addYear,
    byDate,
    planDefault,
    emptyData,
    validData,
    svcEvery,
    norm,
    normStations,
    normPlan,
    svcStatus,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KonsoModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
