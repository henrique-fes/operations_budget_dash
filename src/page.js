/** @custom-page-source jsx */
// Logistics Expense Budget: custom React page for a Databricks AI/BI dashboard (Summary + Diagnostics).
// All names and figures are synthetic.
// Datasets: exp_info    (1 row: report year, as-of date, timestamps)
//           exp_site    (month x division x department x site x package x cost type)
//           exp_account (month x division x department x package x account x cost type)
// Variance = Budget - Actual (positive = savings, green; negative = overspend, orange).
// Aggregates use short keys: b = budget, r = realized (actual), ba / ra = accumulated (YTD), aa / aaa = prior year month / YTD.
var React = (function () {
  try { if (typeof require === 'function') { var m = require('react');
        if (m && m.createElement) return m; if (m && m.default && m.default.createElement) return m.default; } } catch (e) {}
  try { if (typeof R !== 'undefined' && R && R.createElement) return R; } catch (e) {}
  try { if (typeof window !== 'undefined' && window.React) return window.React; } catch (e) {}
  return null;
})();
var h = React.createElement;
var useState = React.useState, useEffect = React.useEffect, useMemo = React.useMemo, useRef = React.useRef;

// ---------------------------------------------------------------- datasets
var DS = {
  exp_info: { marker: 'report_year', cols: ['report_year', 'as_of', 'data_through', 'refreshed_at'] },
  exp_site: { marker: 'total_rows_site', cols: ['month', 'division', 'department', 'site', 'package', 'cost_type', 'budget', 'actual', 'actual_py', 'total_rows_site'] },
  exp_account: { marker: 'total_rows_account', cols: ['month', 'division', 'department', 'package', 'account', 'cost_type', 'budget', 'actual', 'actual_py', 'total_rows_account'] }
};
// dataset ids inside the .lvdash.json (used when the alias does not resolve)
var IDS = { exp_info: '1f0a7c21', exp_site: '2e9b4d32', exp_account: '3d8c5e43' };

// Small fallback sample (columnar), shown with a visible warning when the page receives no data.
var MOCK = {
  exp_info: { columns: ['report_year', 'as_of', 'data_through', 'refreshed_at'], rows: [[2026, '2026-12-15', '—', '—']] },
  exp_site: { columns: DS.exp_site.cols, rows: (function () {
    var out = [], sites = [['Warehousing', 'Central DC', '1010 - Riverbend DC'], ['Warehousing', 'Regional DCs', '1120 - Lakemont DC'], ['Distribution', 'Distribution North', '2110 - Pinecrest Depot'], ['Line Haul', 'Line Haul West', '3210 - Stonegate Hub']];
    var packs = [['Third-Party Freight', 'V', 400], ['Personnel & Benefits', 'F', 520], ['Fleet & Vehicles', 'V', 180], ['Rent & Leases', 'F', 140]];
    for (var m = 1; m <= 12; m++) sites.forEach(function (e, i) { packs.forEach(function (p, j) {
      var bud = p[2] * 1000 * (1 + ((m * 7 + i * 3 + j) % 9) / 40), f = 0.9 + ((m * 5 + i + j * 2) % 9) / 40;
      out.push([m, e[0], e[1], e[2], p[0], p[1], Math.round(bud), Math.round(bud * f * (m <= 11 ? 1 : 0.4)), Math.round(bud * 0.95), 0]); }); });
    out.forEach(function (x) { x[9] = out.length; }); return out; })() },
  exp_account: { columns: DS.exp_account.cols, rows: [] }
};

// ---------------------------------------------------------------- reading helpers
var util = {
  num: function (v) { if (v === null || v === undefined || v === '') return 0; var n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; },
  str: function (v) { return v === null || v === undefined ? '' : String(v); }
};
function fromColumnar(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  var cols = o.columns || (o.schema && (o.schema.fields || o.schema.columns)) || o.fields;
  var rows = o.rows || o.data || o.values || o.data_array;
  if (!Array.isArray(cols) || !Array.isArray(rows)) return null;
  var names = cols.map(function (c) { return typeof c === 'string' ? c : (c && (c.name || c.fieldName || c.columnName || c.alias)) || ''; });
  if (!rows.length) return [];
  if (!Array.isArray(rows[0])) return null;
  return rows.map(function (r) { var x = {}; for (var i = 0; i < names.length; i++) x[names[i]] = r[i]; return x; });
}
function findRows(o, marker, d) {
  d = d || 0;
  if (!o || typeof o !== 'object' || d > 5) return null;
  if (Array.isArray(o)) {
    if (o.length && o[0] && typeof o[0] === 'object' && !Array.isArray(o[0]) && marker in o[0]) return o;
    for (var i = 0; i < Math.min(o.length, 20); i++) { var a = findRows(o[i], marker, d + 1); if (a) return a; }
    return null;
  }
  var c = fromColumnar(o);
  if (c && c.length && marker in c[0]) return c;
  var ks = Object.keys(o);
  for (var k = 0; k < ks.length; k++) {
    var v; try { v = o[ks[k]]; } catch (e) { continue; }
    if (v && typeof v === 'object') { var r = findRows(v, marker, d + 1); if (r) return r; }
  }
  return null;
}
function readProps(props, alias) {
  var m = DS[alias].marker, r = null;
  try { if (props.datasetsByAlias && props.datasetsByAlias[alias]) r = findRows(props.datasetsByAlias[alias], m); } catch (e) {}
  try { if (!r && props.data) r = findRows(props.data[alias] || props.data, m); } catch (e) {}
  try { if (!r) r = findRows(props, m); } catch (e) {}
  return r;
}
function getViz(props) {
  try { if (props && props.viz && props.viz.makeInitialNamedQuery) return props.viz; } catch (e) {}
  try { if (typeof viz !== 'undefined' && viz && viz.makeInitialNamedQuery) return viz; } catch (e) {}
  return null;
}
function buildQuery(alias, name, props) {
  var fields = DS[alias].cols.map(function (c) { return { fieldName: c, expression: '`' + c + '`' }; });
  var nq = null, dsn = name || alias, vz = getViz(props);
  try { if (vz) nq = vz.makeInitialNamedQuery({ datasetName: dsn, fields: fields }); } catch (e) { DIAG['viz.make:' + alias] = 'error: ' + (e && e.message); }
  if (!nq) nq = { queryName: 'q_' + alias, query: { datasetName: dsn, fields: fields, disaggregatedData: true } };
  if (nq.query) nq.query.disaggregatedData = true;
  return nq;
}
function consume(r, cb) {
  if (!r) return false;
  if (typeof r.then === 'function') { r.then(cb, function () {}); return true; }
  if (typeof r.subscribe === 'function') { r.subscribe(cb); return true; }
  cb(r); return true;
}
var DIAG = {};  // debug trace: what each query returned
function shapeOf(o, d) {
  d = d || 0; if (o === null || o === undefined) return String(o);
  if (Array.isArray(o)) return '[' + o.length + ']' + (o.length && d < 2 ? shapeOf(o[0], d + 1) : '');
  if (typeof o !== 'object') return typeof o;
  if (d > 2) return '{…}';
  return '{' + Object.keys(o).slice(0, 8).map(function (k) { var v; try { v = o[k]; } catch (e) { v = '?'; } return k + ':' + shapeOf(v, d + 1); }).join(',') + '}';
}
function useDataset(props, alias, enabled) {
  var st = useState({ rows: null, mock: false }), s = st[0], set = st[1];
  var ref = useRef({ got: false, started: false, props: props });
  ref.current.props = props;               // always the latest props, without restarting the query
  useEffect(function () {
    if (!enabled || ref.current.started) return;
    ref.current.started = true;
    var alive = true, marker = DS[alias].marker;
    function accept(resp) {
      if (!alive) return;
      DIAG['resp:' + alias] = shapeOf(resp);
      var rows = findRows(resp, marker);
      if (rows) { ref.current.got = true; set({ rows: rows, mock: false }); }
    }
    function request(name) {
      var p = ref.current.props, q = p.query;
      if (typeof q !== 'function') return;
      var nq = buildQuery(alias, name, p), cid = p.componentId || p.id;
      DIAG['nq:' + alias] = shapeOf(nq);
      var attempts = [
        ['{query:nq,componentId}', function () { return q({ query: nq, componentId: cid }); }],
        ['{query:nq.query,componentId}', function () { return q({ query: nq.query, componentId: cid }); }],
        ['nq', function () { return q(nq); }],
        ['nq.query', function () { return q(nq.query); }],
        ['(nq, cb)', function () { return q(nq, accept); }],
        ['(nq.query, cb)', function () { return q(nq.query, accept); }],
        ['[nq]', function () { return q([nq]); }]
      ];
      attempts.forEach(function (f) {
        if (ref.current.got) return;
        try {
          var r = f[1]();
          DIAG[alias + ' ' + (name === alias ? 'alias' : 'id') + ' ' + f[0]] = r === undefined ? 'undefined' : (r && typeof r.then === 'function' ? 'Promise' : r && typeof r.subscribe === 'function' ? 'subscribe' : shapeOf(r));
          consume(r, accept);
        } catch (e) { DIAG[alias + ' ' + f[0]] = 'error: ' + (e && e.message); }
      });
    }
    var direct = readProps(props, alias);
    if (direct) accept(direct); else request(alias);
    var t1 = setTimeout(function () { if (alive && !ref.current.got) request(IDS[alias]); }, 4000);
    var t2 = setTimeout(function () { if (alive && !ref.current.got) set({ rows: fromColumnar(MOCK[alias]) || [], mock: true }); }, 15000);
    return function () { alive = false; clearTimeout(t1); clearTimeout(t2); if (!ref.current.got) ref.current.started = false; };
  }, [alias, enabled]);
  useEffect(function () {                  // data delivered through props (published mode)
    if (!ref.current.got) { var d = readProps(props, alias); if (d) { ref.current.got = true; set({ rows: d, mock: false }); } }
  });
  return s;
}

// ---------------------------------------------------------------- formats
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function nf(v, d) { return (v || 0).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
function usd(v) { var n = Math.round(v); return (n < 0 ? '−' : '') + '$' + nf(Math.abs(n)); }
function money(v) { var a = Math.abs(v), s = v < 0 ? '−' : ''; return a >= 1e6 ? s + '$' + nf(a / 1e6, 1) + 'M' : s + '$' + nf(a / 1e3) + 'K'; }
function axis(v) { var a = Math.abs(v); return a >= 1e6 ? nf(v / 1e6, a >= 1e7 ? 0 : 1) + 'M' : nf(v / 1e3) + 'K'; }
function unitFor(max) { return max >= 1e6 ? { d: 1e6, n: '$M' } : { d: 1e3, n: '$K' }; }
function compact(v, u) { var x = v / u.d; return x.toLocaleString('en-US', { maximumFractionDigits: Math.abs(x) >= 100 ? 0 : 1 }); }
function pct(v) { return isFinite(v) ? nf(v * 100, 1) + '%' : '—'; }
function sgn(v) { return isFinite(v) ? (v > 0 ? '+' : '') + nf(v * 100, 1) + '%' : '—'; }
function sortText(a, b) { return String(a).localeCompare(String(b), 'en'); }
function uniq(arr) { var s = {}, o = []; arr.forEach(function (x) { if (x && !s[x]) { s[x] = 1; o.push(x); } }); return o.sort(sortText); }

// ---------------------------------------------------------------- CSS (scoped to .exp)
var CSS = `
.exp{ --bg:#F5F6F8; --surface:#FFFFFF; --surface-2:#EFF1F4; --ink:#1B2430; --ink2:#566070; --accent:#4F46E5; --pos-c:#0B7A5E; --neg-c:#B9410B; --line-c:#E1E5EA; --card:#2A3342; --posbg:#E2F3EE; --negbg:#FBEBE2;
  font-family:Inter,"Segoe UI",Arial,sans-serif; background:var(--bg); color:var(--ink); padding:16px; box-sizing:border-box; min-height:100%; font-size:14px; line-height:1.45; }
@media (prefers-color-scheme: dark){ .exp:not([data-theme="light"]){ --bg:#12161D; --surface:#1B212B; --surface-2:#232A36; --card:#2F3847; --ink:#F2F4F7; --ink2:#A9B2C0; --accent:#6366F1; --pos-c:#3CCFA4; --neg-c:#F08A4B; --line-c:#303948; --posbg:rgba(60,207,164,.12); --negbg:rgba(240,138,75,.14); } }
.exp[data-theme="dark"]{ --bg:#12161D; --surface:#1B212B; --surface-2:#232A36; --card:#2F3847; --ink:#F2F4F7; --ink2:#A9B2C0; --accent:#6366F1; --pos-c:#3CCFA4; --neg-c:#F08A4B; --line-c:#303948; --posbg:rgba(60,207,164,.12); --negbg:rgba(240,138,75,.14); }
.exp *{ box-sizing:border-box; min-width:0; }
.exp .num{ font-variant-numeric:tabular-nums; text-align:right; white-space:nowrap; }
.exp .top{ display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px 20px; align-items:flex-end; }
.exp h1{ margin:0; font-size:26px; line-height:1.15; font-weight:800; }
.exp .sub{ color:var(--ink2); font-size:13px; margin:4px 0 0; }
.exp .meta{ color:var(--ink2); font-size:12px; text-align:right; }
.exp .tabs{ display:flex; gap:6px; margin:14px 0 10px; }
.exp .tab{ border:1px solid var(--line-c); background:var(--surface); color:var(--ink); padding:8px 16px; border-radius:8px; font-weight:700; cursor:pointer; font:inherit; font-weight:700; }
.exp .tab.on{ background:var(--accent); border-color:var(--accent); color:#fff; }
.exp .filters{ display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:8px; background:var(--surface); border:1px solid var(--line-c); border-radius:12px; padding:10px; }
.exp .filters label{ display:flex; flex-direction:column; gap:3px; font-size:12px; color:var(--ink2); }
.exp select,.exp input{ font:inherit; font-size:14px; min-height:36px; border-radius:6px; border:1px solid var(--line-c); background:var(--surface-2); color:var(--ink); padding:0 8px; }
.exp .notice{ margin:10px 0 0; padding:8px 12px; border-radius:8px; background:var(--negbg); color:var(--ink); font-size:13px; border-left:4px solid var(--neg-c); }
.exp .notice.info{ background:var(--surface); border-left-color:var(--accent); }
.exp .kpis{ display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:10px; margin-top:12px; }
.exp .kg{ background:var(--surface); border:1px solid var(--line-c); border-radius:12px; padding:12px 14px; }
.exp .kg h3{ margin:0 0 8px; font-size:12px; color:var(--ink2); font-weight:700; }
.exp .kr{ display:grid; grid-template-columns:1fr 1fr; gap:8px 14px; }
.exp .k small{ display:block; font-size:12px; color:var(--ink2); }
.exp .k b{ display:block; font-size:22px; font-weight:800; font-variant-numeric:tabular-nums; white-space:nowrap; }
.exp .pos{ color:var(--pos-c); } .exp .neg{ color:var(--neg-c); }
.exp .grid2{ display:grid; grid-template-columns:repeat(auto-fit,minmax(420px,1fr)); gap:10px; margin-top:10px; }
.exp .card{ background:var(--surface); border:1px solid var(--line-c); border-radius:12px; padding:12px 14px; margin-top:10px; }
.exp .grid2 .card{ margin-top:0; }
.exp .card h2{ margin:0; font-size:16px; font-weight:800; }
.exp .leg{ display:flex; flex-wrap:wrap; gap:4px 14px; font-size:12px; color:var(--ink2); margin:6px 0 2px; }
.exp .leg i{ display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:5px; vertical-align:-1px; }
.exp .leg i.ln{ height:3px; vertical-align:2px; }
.exp .leg i.ds{ width:16px; height:0; background:none !important; border-top:3px dashed; vertical-align:3px; }
.exp .leg i.dt{ width:16px; height:0; background:none !important; border-top:2px dotted; vertical-align:3px; }
.exp svg text{ font-size:11px; fill:var(--ink2); font-family:inherit; }
.exp svg text.lb{ font-weight:700; fill:var(--ink); paint-order:stroke; stroke:var(--surface); stroke-width:3px; stroke-linejoin:round; }
.exp svg text.lbin{ font-weight:700; fill:#fff; }
.exp svg text.un{ font-size:10.5px; }
.exp .scroll{ overflow-x:auto; margin-top:8px; }
.exp table{ width:100%; border-collapse:collapse; font-size:13px; }
.exp th{ background:var(--card); color:#fff; text-align:right; padding:7px 9px; white-space:nowrap; font-weight:700; }
.exp th:first-child{ text-align:left; }
.exp td{ padding:6px 9px; border-bottom:1px solid var(--line-c); }
.exp td.dp{ background:var(--posbg); color:var(--pos-c); font-weight:700; }
.exp td.dn{ background:var(--negbg); color:var(--neg-c); font-weight:700; }
.exp tr.sub td{ background:var(--surface-2); font-weight:700; }
.exp tr.tot td{ background:var(--card); color:#fff; font-weight:800; }
.exp tr.tot td.dp,.exp tr.tot td.dn{ background:var(--card); }
.exp tr.click td:first-child{ cursor:pointer; }
.exp tr.click td:first-child:hover{ color:var(--accent); }
.exp tr.child td{ font-size:12px; color:var(--ink2); }
.exp tr.child td:first-child{ padding-left:26px; }
.exp tr.child.sub td{ color:var(--ink); font-weight:700; border-bottom:2px solid var(--line-c); }
.exp tr.child td.dp{ color:var(--pos-c); } .exp tr.child td.dn{ color:var(--neg-c); }
.exp .bars{ display:grid; gap:5px; margin-top:8px; }
.exp .bar{ display:grid; grid-template-columns:minmax(0,2.4fr) minmax(0,3fr) auto; gap:8px; align-items:center; font-size:12px; }
.exp .trk{ height:12px; background:var(--line-c); border-radius:3px; overflow:hidden; }
.exp .trk span{ display:block; height:100%; background:var(--neg-c); }
.exp .vgbar{ display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:8px; }
.exp .vgbar input{ flex:1 1 220px; }
.exp .btn{ font:inherit; font-weight:700; min-height:36px; padding:0 14px; border-radius:6px; border:0; background:var(--accent); color:#fff; cursor:pointer; }
.exp .btn.barH{ background:transparent; color:var(--ink); border:1px solid var(--line-c); }
.exp .btn:disabled{ opacity:.45; cursor:default; }
.exp .vg td,.exp .vg th{ white-space:nowrap; font-size:12px; }
.exp .vg th{ text-align:left; } .exp .vg th.n{ text-align:right; }
.exp .pager{ display:flex; gap:8px; justify-content:flex-end; align-items:center; margin-top:8px; font-size:12px; color:var(--ink2); }
.exp .footer{ color:var(--ink2); font-size:12px; margin-top:12px; }
.exp .verdict{ background:var(--surface); border:1px solid var(--line-c); border-radius:12px; padding:14px 16px; margin-top:12px; }
.exp .verdict h2{ font-size:20px; margin:0; }
.exp .verdict p{ margin:6px 0 0; color:var(--ink2); font-size:14px; max-width:90ch; }
.exp .dkp{ display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-top:12px; }
.exp .dkp .k{ background:var(--surface-2); border-radius:8px; padding:8px 10px; }
.exp .dkp .k i{ display:block; font-style:normal; font-size:11px; color:var(--ink2); }
.exp .dv{ display:grid; grid-template-columns:minmax(0,2.3fr) minmax(0,1fr) minmax(0,1fr) auto; gap:8px; align-items:center; font-size:12px; margin-top:5px; }
.exp .dv .l,.exp .dv .r{ height:12px; display:flex; }
.exp .dv .r{ margin-left:-8px; }
.exp .dv .l{ justify-content:flex-end; border-right:1px solid var(--ink2); }
.exp .dv .l span{ background:var(--neg-c); border-radius:3px 0 0 3px; }
.exp .dv .r span{ background:var(--pos-c); border-radius:0 3px 3px 0; }
.exp .dv b{ min-width:80px; }
.exp table.heatmap{ font-size:11px; }
.exp table.heatmap th{ background:none; color:var(--ink2); text-align:center; padding:3px; }
.exp table.heatmap th:first-child{ text-align:left; }
.exp table.heatmap td{ padding:0; border:2px solid var(--surface); text-align:center; height:26px; min-width:38px; font-variant-numeric:tabular-nums; }
.exp table.heatmap td.nm{ text-align:left; padding-right:8px; white-space:nowrap; border:0; }
.exp table.heatmap td.cl{ text-align:left; padding-left:8px; border:0; white-space:nowrap; }
.exp .tag{ display:inline-block; padding:1px 8px; border-radius:99px; font-size:11px; font-weight:700; }
.exp .tag.c{ background:var(--negbg); color:var(--neg-c); } .exp .tag.r{ background:rgba(255,170,0,.18); color:var(--ink); } .exp .tag.p{ background:var(--surface-2); color:var(--ink2); }
.exp .verdict.month{ margin-top:12px; }
.exp .seg{ display:inline-flex; margin-top:12px; border:1px solid var(--line-c); border-radius:8px; overflow:hidden; background:var(--surface); }
.exp .seg button{ font:inherit; font-weight:700; min-height:36px; padding:0 20px; border:0; background:transparent; color:var(--ink); cursor:pointer; }
.exp .seg button.on{ background:var(--accent); color:#fff; }
.exp .verdict .eyebrow{ margin:0 0 4px; font-size:13px; font-weight:700; color:var(--accent); }
.exp table.sites td.nm{ cursor:pointer; min-width:190px; } .exp table.sites td.nm:hover{ color:var(--accent); }
`;

// ---------------------------------------------------------------- aggregation
function costTypeName(v) { v = util.str(v); return v === 'F' ? 'Fixed' : v === 'V' ? 'Variable' : v; }
function emptyAgg() { return { b: 0, r: 0, ba: 0, ra: 0, aa: 0, aaa: 0 }; }
function sumBy(list, keyFn, refMonth) {
  var m = {};
  list.forEach(function (x) {
    var k = keyFn(x), a = m[k] || (m[k] = emptyAgg());
    if (x.month === refMonth) { a.b += x.budget; a.r += x.actual; a.aa += x.actual_py; }
    if (x.month <= refMonth) { a.ba += x.budget; a.ra += x.actual; a.aaa += x.actual_py; }
  });
  return m;
}
function hasValue(a) { return Math.abs(a.b) + Math.abs(a.r) + Math.abs(a.ba) + Math.abs(a.ra) > 0.5; }
function norm(rows, kind) {
  return (rows || []).map(function (x) {
    var o = { month: Math.round(util.num(x.month)), division: util.str(x.division), department: util.str(x.department), package: util.str(x.package), cost_type: costTypeName(x.cost_type),
              budget: util.num(x.budget), actual: util.num(x.actual), actual_py: util.num(x.actual_py) };
    if (kind === 'site') { o.site = util.str(x.site); }
    if (kind === 'account') { o.account = util.str(x.account); }
    return o;
  });
}

// ---------------------------------------------------------------- SVG charts
function ComboChart(p) {
  var W = 620, H = 250, L = 52, Rr = 8, T = 10, B = 24;
  var s = p.series, kb = p.bar, kl = p.line;
  var max = 1; s.forEach(function (x) { max = Math.max(max, x[kb] || 0, x[kl] || 0); });
  var step = Math.pow(10, Math.floor(Math.log10(max / 4))), st = [1, 2, 2.5, 5, 10].map(function (k) { return k * step; }).filter(function (k) { return k >= max / 4; })[0] || max / 4;
  var top = Math.ceil(max * 1.04 / st) * st, tk = []; for (var v = 0; v <= top + 1e-6; v += st) tk.push(v);
  var y = function (v) { return T + (H - T - B) * (1 - v / top); }, bw = (W - L - Rr) / 12, x = function (i) { return L + bw * i + bw / 2; };
  var els = [], label = [], u = unitFor(max);
  tk.forEach(function (t, i) { els.push(h('line', { key: 'g' + i, x1: L, x2: W - Rr, y1: y(t), y2: y(t), stroke: 'var(--line-c)' }), h('text', { key: 't' + i, x: L - 6, y: y(t) + 4, textAnchor: 'end' }, axis(t))); });
  MONTHS.forEach(function (n, i) { els.push(h('text', { key: 'm' + i, x: x(i), y: H - 6, textAnchor: 'middle' }, n)); });
  s.forEach(function (d, i) {
    if (d[kb] === null) return;
    var val = Math.max(0, d[kb]), ok = d[kb] <= d[kl], partial = i + 1 === p.currentMonth;
    els.push(h('rect', { key: 'b' + i, x: x(i) - bw * 0.32, y: y(val), width: bw * 0.64, height: Math.max(0, y(0) - y(val)), rx: 3,
      fill: ok ? 'var(--pos-c)' : 'var(--neg-c)', opacity: partial ? 0.45 : 1 },
      h('title', null, MONTHS[i] + ': Actual ' + usd(d[kb]) + ' · Budget ' + usd(d[kl]) + (partial ? ' (month in progress)' : ''))));
    var barH = y(0) - y(val);                       // actual label: centered in the column, or above it when it does not fit
    label.push(barH > 30 && !partial
      ? h('text', { key: 'r' + i, className: 'lbin', x: x(i), y: y(val) + barH / 2 + 4, textAnchor: 'middle' }, compact(d[kb], u))
      : h('text', { key: 'r' + i, className: 'lb', x: x(i), y: y(val) - 5, textAnchor: 'middle' }, compact(d[kb], u)));
  });
  var pts = s.map(function (d, i) { return x(i) + ',' + y(d[kl]); }).join(' ');
  els.push(h('polyline', { key: 'l', points: pts, fill: 'none', stroke: 'var(--accent)', strokeWidth: 2.5, strokeDasharray: '6 4' }));
  s.forEach(function (d, i) { els.push(h('circle', { key: 'c' + i, cx: x(i), cy: y(d[kl]), r: 3.5, fill: 'var(--surface)', stroke: 'var(--accent)', strokeWidth: 2 }, h('title', null, MONTHS[i] + ': Budget ' + usd(d[kl])))); });
  els = els.concat(label);
  els.push(h('text', { key: 'un', className: 'un', x: W - Rr, y: T + 2, textAnchor: 'end' }, 'Actual labels in ' + u.n));
  return h('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': p.label }, els);
}
function LineChart(p) {
  var W = 1240, H = 240, L = 56, Rr = 60, T = 10, B = 24, s = p.series;
  var vals = []; s.forEach(function (d) { vals.push(d.b); if (d.r !== null) vals.push(d.r); if (d.aa) vals.push(d.aa); });
  var pos = vals.filter(function (v) { return v > 0; });
  var mn = pos.length ? Math.min.apply(null, pos) * 0.9 : 0, mx = Math.max.apply(null, vals.concat([1])) * 1.03, span = (mx - mn) || 1;
  var y = function (v) { return T + (H - T - B) * (1 - (v - mn) / span); }, bw = (W - L - Rr) / 12, x = function (i) { return L + bw * i + bw / 2; };
  var els = [];
  [0, 0.25, 0.5, 0.75, 1].forEach(function (k, i) { var v = mn + span * k; els.push(h('line', { key: 'g' + i, x1: L, x2: W - Rr, y1: y(v), y2: y(v), stroke: 'var(--line-c)' }), h('text', { key: 't' + i, x: L - 6, y: y(v) + 4, textAnchor: 'end' }, axis(v))); });
  MONTHS.forEach(function (n, i) { els.push(h('text', { key: 'm' + i, x: x(i), y: H - 6, textAnchor: 'middle' }, n)); });
  function series(k, color, strokeW, tr, name) {
    var p2 = []; s.forEach(function (d, i) { if (d[k] !== null && !(k === 'aa' && !d[k])) p2.push([x(i), y(d[k]), i]); });
    if (!p2.length) return;
    els.push(h('polyline', { key: 'p' + k, points: p2.map(function (q) { return q[0] + ',' + q[1]; }).join(' '), fill: 'none', stroke: color, strokeWidth: strokeW, strokeDasharray: tr || null }));
    var u = p2[p2.length - 1];
    els.push(h('text', { key: 'u' + k, x: u[0] + 8, y: u[1] + 4, style: { fill: color, fontWeight: 700 } }, name));
  }
  series('aa', 'var(--ink2)', 1.5, '3 3', 'Prior yr');
  series('b', 'var(--accent)', 2.5, '6 4', 'Budget');
  series('r', 'var(--ink)', 3, null, 'Actual');
  var u = unitFor(mx);
  s.forEach(function (d, i) {
    if (d.r === null) return;
    var above = d.r >= Math.max(d.b, d.aa || 0);   // label above when Actual is the top line, otherwise below
    els.push(h('text', { key: 'lr' + i, className: 'lb', x: x(i), y: above ? Math.max(10, y(d.r) - 9) : Math.min(H - B - 4, y(d.r) + 17), textAnchor: 'middle' }, compact(d.r, u)));
  });
  els.push(h('text', { key: 'un', className: 'un', x: W - Rr, y: T + 2, textAnchor: 'end' }, 'Actual labels in ' + u.n));
  return h('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': 'Budget, actual and prior-year actual by month' }, els);
}

function Spark(p) {
  var W = 110, H = 24, v = p.vals, ok = v.filter(function (x) { return x !== null; });
  if (!ok.length) return null;
  var mx = Math.max.apply(null, [0.05].concat(ok.map(Math.abs))), bw = W / v.length;
  return h('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' },
    [h('line', { key: 'z', x1: 0, x2: W, y1: H / 2, y2: H / 2, stroke: 'var(--line-c)' })].concat(v.map(function (x, i) {
      if (x === null) return null;
      var hh = Math.max(1, Math.abs(x) / mx * H / 2);
      return h('rect', { key: i, x: i * bw + 1, width: Math.max(1, bw - 2), y: x > 0 ? H / 2 - hh : H / 2, height: hh, fill: x > 0 ? 'var(--neg-c)' : 'var(--pos-c)' });
    })));
}

// ---------------------------------------------------------------- table components
function tableRow(label, a, cls, onClick, key) {
  var dv = a.b - a.r, da = a.ba - a.ra;
  function dcell(v) { return h('td', { className: 'num ' + (v > 0.5 ? 'dp' : v < -0.5 ? 'dn' : '') }, usd(v)); }
  return h('tr', { key: key || label, className: (cls || '') + (onClick ? ' click' : '') },
    h('td', { onClick: onClick || null, title: onClick ? 'Click to expand or collapse' : null }, label),
    h('td', { className: 'num' }, usd(a.b)), h('td', { className: 'num' }, usd(a.r)), dcell(dv),
    h('td', { className: 'num' }, usd(a.ba)), h('td', { className: 'num' }, usd(a.ra)), dcell(da),
    h('td', { className: 'num' }, a.ba ? pct(a.ra / a.ba) : '—'));
}
function tableHead(label) {
  return h('thead', null, h('tr', null, [label, 'Budget', 'Actual', 'Variance', 'Budget YTD', 'Actual YTD', 'Variance YTD', '% Used YTD'].map(function (c, i) { return h('th', { key: i }, c); })));
}

// ---------------------------------------------------------------- page
function LogisticsExpensePage(props) {
  var st = useState(function () { try { var a = localStorage.getItem('exp_tab'); return a === 'dg' ? 'dg' : 'summaryView'; } catch (e) { return 'summaryView'; } }), tab = st[0], setTab = st[1];
  var inf = useDataset(props, 'exp_info', true), siteData = useDataset(props, 'exp_site', true);
  var accountData = useDataset(props, 'exp_account', !!siteData.rows);          // accounts load after the main dataset
  var f = useState({ month: 0, division: '', department: '', site: '', package: '', account: '', cost_type: '' }), F = f[0], setF = f[1];
  var ab = useState({}), open = ab[0], setOpen = ab[1];
  var md = useState(function () { try { return localStorage.getItem('exp_diag_mode') === 'month' ? 'month' : 'acm'; } catch (e) { return 'acm'; } }), mode = md[0], setMode = md[1];
  function switchMode(m) { setMode(m); try { localStorage.setItem('exp_diag_mode', m); } catch (e) {} }

  var E = useMemo(function () { return norm(siteData.rows, 'site'); }, [siteData.rows]);
  var C = useMemo(function () { return norm(accountData.rows, 'account'); }, [accountData.rows]);
  var info = inf.rows && inf.rows[0] ? inf.rows[0] : {};
  // "today" is the data as-of date, so months in progress do not depend on the browser clock
  var today = info.as_of ? new Date(String(info.as_of).slice(0, 10) + 'T00:00:00') : new Date();
  var year = Math.round(util.num(info.report_year)) || today.getFullYear();
  var currentMonth = year === today.getFullYear() ? today.getMonth() + 1 : 0;
  var refMonth = F.month || currentMonth || 12;

  function trunc(d, alias) {
    if (!d.rows || d.mock) return null;
    var tl = d.rows.length ? Math.round(util.num(d.rows[0][DS[alias].marker])) : 0;
    return tl && tl !== d.rows.length ? 'Incomplete result in ' + alias + ': the query reported ' + nf(tl) + ' rows and the page received ' + nf(d.rows.length) + '. Metrics are blocked.' : null;
  }
  var siteError = trunc(siteData, 'exp_site'), accountError = trunc(accountData, 'exp_account');

  function upd(k, v) {
    var n = Object.assign({}, F); n[k] = v;
    if (k === 'division') { n.department = ''; n.site = ''; }
    if (k === 'department') { n.site = ''; }
    if (k === 'package') { n.account = ''; }
    setF(n); setOpen({});
  }
  function switchTab(a) { setTab(a); try { localStorage.setItem('exp_tab', a); } catch (e) {} }

  // filtered rows: with an account selected, use exp_account (no site at that grain)
  var useAccounts = !!F.account;
  var base = useMemo(function () {
    var src = useAccounts ? C : E;
    return src.filter(function (x) {
      return (!F.division || x.division === F.division) && (!F.department || x.department === F.department) && (!F.package || x.package === F.package) && (!F.cost_type || x.cost_type === F.cost_type) &&
             (useAccounts ? x.account === F.account : (!F.site || x.site === F.site));
    });
  }, [E, C, F.division, F.department, F.package, F.cost_type, F.site, F.account]);

  var tot = sumBy(base, function () { return 'T'; }, refMonth).T || emptyAgg();
  var series = useMemo(function () {
    var s = []; for (var i = 0; i < 12; i++) s.push({ b: 0, r: 0, aa: 0 });
    base.forEach(function (x) { var d = s[x.month - 1]; if (d) { d.b += x.budget; d.r += x.actual; d.aa += x.actual_py; } });
    var ult = 0; s.forEach(function (d, i) { if (Math.abs(d.r) > 0.5 && (i + 1 <= Math.max(currentMonth, refMonth))) ult = i + 1; });
    var co = 0, cr = 0;
    return s.map(function (d, i) { co += d.b; cr += d.r; return { b: d.b, r: i < ult ? d.r : null, aa: d.aa, ba: co, ra: i < ult ? cr : null }; });
  }, [base, refMonth, currentMonth]);

  // filter options
  var divisionOpts = uniq(E.map(function (x) { return x.division; }));
  var departmentOpts = uniq(E.filter(function (x) { return !F.division || x.division === F.division; }).map(function (x) { return x.department; }));
  var siteOpts = uniq(E.filter(function (x) { return (!F.division || x.division === F.division) && (!F.department || x.department === F.department); }).map(function (x) { return x.site; }));
  var packageOpts = uniq(E.map(function (x) { return x.package; }));
  var accountOpts = uniq(C.filter(function (x) { return !F.package || x.package === F.package; }).map(function (x) { return x.account; }));

  function sel(label, k, ops, allLabel) {
    return h('label', { key: k }, label, h('select', { value: F[k], onChange: function (e) { upd(k, e.target.value); } },
      [h('option', { key: '_', value: '' }, allLabel || 'All')].concat(ops.map(function (o) { return h('option', { key: o, value: o }, o); }))));
  }
  var filters = h('div', { className: 'filters' },
    h('label', { key: 'month' }, 'Reference month', h('select', { value: refMonth, onChange: function (e) { upd('month', +e.target.value); } },
      MONTHS.map(function (n, i) { return h('option', { key: i, value: i + 1 }, n + ' ' + year + (i + 1 === currentMonth ? ' (current)' : '')); }))),
    sel('Division', 'division', divisionOpts), sel('Department', 'department', departmentOpts), sel('Site', 'site', siteOpts),
    sel('Package', 'package', packageOpts, 'All'), sel('Account', 'account', accountOpts), sel('Fixed / Variable', 'cost_type', ['Fixed', 'Variable'], 'All'));

  var mock = siteData.mock;
  var usedYtd = tot.ba ? tot.ra / tot.ba : NaN;
  var headline = !siteData.rows ? 'Loading…' : (isFinite(usedYtd) ? (F.account || (F.site && !useAccounts ? F.site : '') || F.department || F.division || 'Logistics') + (F.package && !F.account ? ' · ' + F.package : '') + ' used ' + pct(usedYtd) + ' of budget through ' + MONTHS[refMonth - 1] + ' ' + year : 'No budget in the period');

  var header = h('div', { className: 'top' },
    h('div', null, h('h1', null, 'Logistics Expense Budget | ' + (tab === 'dg' ? 'Diagnostics' : 'Summary')),
      h('p', { className: 'sub' }, headline + ' · variance = budget − actual; green = savings, orange = overspend' + (refMonth === currentMonth ? ' · ' + MONTHS[refMonth - 1] + ' in progress' : ''))),
    h('div', { className: 'meta' }, 'Data through ' + (info.data_through || '—'), h('br'), 'Refreshed ' + (info.refreshed_at || '—')));

  var notices = [];
  if (mock) notices.push(h('div', { key: 'm', className: 'notice' }, 'Sample data: the page did not receive the dashboard datasets within 15 s.',
    h('details', null, h('summary', null, 'Debug details (send to the page maintainer)'),
      h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '11px', margin: '6px 0 0' } },
        'props: ' + Object.keys(props || {}).join(', ') + '\nquery: ' + typeof (props && props.query) + ' / args=' + (props && props.query && props.query.length) +
        '\nquery source: ' + (function () { try { return String(props.query).slice(0, 600); } catch (e) { return '?'; } })() +
        '\nprops.viz: ' + shapeOf(props && props.viz) + '\nviz global: ' + (typeof viz) +
        '\ndatasetsByAlias: ' + shapeOf(props && props.datasetsByAlias) +
        '\ndatasets: ' + shapeOf(props && props.datasets) +
        '\nhost: ' + shapeOf(props && props.host) + '\nfilters: ' + shapeOf(props && props.filters) +
        Object.keys(DIAG).map(function (k) { return '\n' + k + ' → ' + String(DIAG[k]).slice(0, 400); }).join('')))));
  if (useAccounts && F.site) notices.push(h('div', { key: 'c', className: 'notice info' }, 'The Account filter uses the account-level dataset, which has no site: the Site filter was ignored.'));
  if (siteError) notices.push(h('div', { key: 'e', className: 'notice' }, siteError));
  if (useAccounts && accountError) notices.push(h('div', { key: 'e2', className: 'notice' }, accountError));
  var blocked = !!(siteError || (useAccounts && accountError));

  // ---------------- Summary
  function summaryView() {
    if (!siteData.rows) return h('div', { className: 'notice info' }, 'Loading dashboard data…');
    if (blocked) return null;
    function K(label, v, cls) { return h('div', { className: 'k' }, h('small', null, label), h('b', { className: cls || '' }, v)); }
    var dv = tot.b - tot.r, da = tot.ba - tot.ra, vmes = tot.aa ? tot.r / tot.aa - 1 : NaN, vacm = tot.aaa ? tot.ra / tot.aaa - 1 : NaN;
    var kpis = h('div', { className: 'kpis' },
      h('div', { className: 'kg' }, h('h3', null, 'Month · ' + MONTHS[refMonth - 1] + ' ' + year), h('div', { className: 'kr' },
        K('Budget', money(tot.b)), K('Actual', money(tot.r)), K('Variance', money(dv), dv >= 0 ? 'pos' : 'neg'), K('Budget used', pct(tot.r / tot.b), tot.r <= tot.b ? 'pos' : 'neg'))),
      h('div', { className: 'kg' }, h('h3', null, 'Year to date through ' + MONTHS[refMonth - 1]), h('div', { className: 'kr' },
        K('Budget YTD', money(tot.ba)), K('Actual YTD', money(tot.ra)), K('Variance YTD', money(da), da >= 0 ? 'pos' : 'neg'), K('Budget used YTD', pct(usedYtd), tot.ra <= tot.ba ? 'pos' : 'neg'))),
      h('div', { className: 'kg' }, h('h3', null, 'Versus ' + (year - 1)), h('div', { className: 'kr' },
        K('Actual month vs ' + (year - 1), sgn(vmes), isFinite(vmes) ? (vmes <= 0 ? 'pos' : 'neg') : ''), K('Actual YTD vs ' + (year - 1), sgn(vacm), isFinite(vacm) ? (vacm <= 0 ? 'pos' : 'neg') : ''),
        K('Actual month ' + (year - 1), tot.aa ? money(tot.aa) : '—'), K('Actual YTD ' + (year - 1), tot.aaa ? money(tot.aaa) : '—'))));
    var leg = function (rowsIn) { return h('div', { className: 'leg' }, h('span', null, h('i', { style: { background: 'var(--pos-c)' } }), 'Within budget'),
      h('span', null, h('i', { style: { background: 'var(--neg-c)' } }), 'Over budget'), h('span', null, h('i', { className: 'ln', style: { background: 'var(--accent)' } }), rowsIn + ' (target, dashed)')); };
    var charts = h('div', { className: 'grid2' },
      h('div', { className: 'card' }, h('h2', null, 'Monthly: actual vs budget'), leg('Budget'),
        h(ComboChart, { series: series, bar: 'r', line: 'b', currentMonth: currentMonth, label: 'Monthly actual as columns against budget as a line' })),
      h('div', { className: 'card' }, h('h2', null, 'Year to date: actual vs budget'), leg('Budget YTD'),
        h(ComboChart, { series: series, bar: 'ra', line: 'ba', currentMonth: currentMonth, label: 'YTD actual as columns against YTD budget as a line' })));
    var lineCard = h('div', { className: 'card' }, h('h2', null, 'Monthly view vs ' + (year - 1)),
      h('div', { className: 'leg' },
        h('span', null, h('i', { className: 'ds', style: { borderColor: 'var(--accent)' } }), 'Budget (target)'),
        h('span', null, h('i', { className: 'ln', style: { background: 'var(--ink)' } }), 'Actual ' + year),
        h('span', null, h('i', { className: 'dt', style: { borderColor: 'var(--ink2)' } }), 'Actual ' + (year - 1))),
      h(LineChart, { series: series }));

    // By division
    var mD = sumBy(base, function (x) { return x.division; }, refMonth);
    var divisionTable = h('div', { className: 'card' }, h('h2', null, 'By Division'), h('div', { className: 'scroll' }, h('table', null, tableHead('Division'),
      h('tbody', null, Object.keys(mD).sort(sortText).filter(function (k) { return hasValue(mD[k]); }).map(function (k) { return tableRow(k, mD[k]); }).concat([tableRow('Grand total', tot, 'tot', null, '_tot')])))));

    // By package (Fixed/Variable subtotals, expandable accounts)
    var packageRows = [];
    ['Fixed', 'Variable'].forEach(function (fv) {
      var sub = base.filter(function (x) { return x.cost_type === fv; });
      var s = sumBy(sub, function () { return 'T'; }, refMonth).T; if (!s || !hasValue(s)) return;
      packageRows.push(tableRow(fv, s, 'sub', null, 'fv' + fv));
      var mp = sumBy(sub, function (x) { return x.package; }, refMonth);
      Object.keys(mp).sort(sortText).filter(function (k) { return hasValue(mp[k]); }).forEach(function (k) {
        var id = 'p|' + fv + '|' + k, isOpen = !!open[id];
        packageRows.push(tableRow((isOpen ? '▾ ' : '▸ ') + k, mp[k], '', function () { var n = Object.assign({}, open); n[id] = !isOpen; setOpen(n); }, id));
        if (isOpen) {
          var accountRows = C.filter(function (x) { return x.cost_type === fv && x.package === k && (!F.division || x.division === F.division) && (!F.department || x.department === F.department) && (!F.account || x.account === F.account); });
          var mc = sumBy(accountRows, function (x) { return x.account; }, refMonth);
          var ks = Object.keys(mc).sort(sortText).filter(function (q) { return hasValue(mc[q]); });
          if (!ks.length) packageRows.push(h('tr', { key: id + '_v', className: 'child' }, h('td', { colSpan: 8 }, accountData.rows ? 'No accounts for these filters.' : 'Loading accounts…')));
          ks.forEach(function (q) { packageRows.push(tableRow(q, mc[q], 'child', null, id + '|' + q)); });
        }
      });
    });
    packageRows.push(tableRow('Grand total', tot, 'tot', null, '_totp'));
    var packageTable = h('div', { className: 'card' }, h('h2', null, 'By Package'),
      h('p', { className: 'sub' }, 'Grouped by cost type, with subtotals. Click a package to see its accounts' + (F.site && !useAccounts ? ' (accounts ignore the Site filter)' : '') + '.'),
      h('div', { className: 'scroll' }, h('table', null, tableHead('Cost type / Package'), h('tbody', null, packageRows))));

    // By department (expandable sites, with subtotal)
    var mG = sumBy(base, function (x) { return x.department; }, refMonth), departmentRows = [];
    Object.keys(mG).sort(sortText).filter(function (k) { return hasValue(mG[k]); }).forEach(function (k) {
      var id = 'g|' + k, isOpen = !!open[id];
      departmentRows.push(tableRow((isOpen ? '▾ ' : '▸ ') + k, mG[k], '', useAccounts ? null : function () { var n = Object.assign({}, open); n[id] = !isOpen; setOpen(n); }, id));
      if (isOpen && !useAccounts) {
        var mf = sumBy(base.filter(function (x) { return x.department === k; }), function (x) { return x.site; }, refMonth);
        Object.keys(mf).sort(sortText).filter(function (q) { return hasValue(mf[q]); }).forEach(function (q) { departmentRows.push(tableRow(q, mf[q], 'child', null, id + '|' + q)); });
        departmentRows.push(tableRow('Subtotal ' + k, mG[k], 'child sub', null, id + '|_sub'));
      }
    });
    departmentRows.push(tableRow('Grand total', tot, 'tot', null, '_totg'));
    var departmentTable = h('div', { className: 'card' }, h('h2', null, 'By Department'),
      h('p', { className: 'sub' }, useAccounts ? 'Sites cannot be expanded with an Account filter (the account-level dataset has no site).' : 'Click a department to see its sites, with subtotal.'),
      h('div', { className: 'scroll' }, h('table', null, tableHead('Department / Site'), h('tbody', null, departmentRows))));

    // Largest overspends
    var mo = sumBy(base, function (x) { return x.package + ' · ' + x.department; }, refMonth);
    var arr = Object.keys(mo).map(function (k) { return [k, mo[k].b - mo[k].r]; }).filter(function (x) { return x[1] < -0.5; }).sort(function (a, b) { return a[1] - b[1]; }).slice(0, 12);
    var maxOver = arr.length ? -arr[0][1] : 1;
    var overspendCard = h('div', { className: 'card' }, h('h2', null, arr.length ? 'Largest overspend of the month: ' + arr[0][0] : 'No overspend this month'),
      h('p', { className: 'sub' }, 'Package × department with negative variance in ' + MONTHS[refMonth - 1] + ' ' + year + '.'),
      h('div', { className: 'bars' }, arr.map(function (x) { return h('div', { key: x[0], className: 'bar' }, h('span', null, x[0]),
        h('div', { className: 'trk' }, h('span', { style: { width: (-x[1] / maxOver * 100).toFixed(1) + '%' } })), h('b', { className: 'num neg' }, money(x[1]))); })));
    return h('div', null, kpis, charts, lineCard, divisionTable, packageTable, departmentTable, overspendCard);
  }

  // ---------------- Diagnostics
  function diagnosticsView() {
    if (!siteData.rows) return h('div', { className: 'notice info' }, 'Loading dashboard data…');
    if (blocked) return null;
    var ymToday = today.getFullYear() * 100 + today.getMonth() + 1;
    var closed = []; for (var m = 1; m <= refMonth; m++) if (year * 100 + m < ymToday) closed.push(m);   // closed months
    var s = []; for (var i = 0; i < 12; i++) s.push({ b: 0, r: 0 });
    base.forEach(function (x) { var d = s[x.month - 1]; if (d) { d.b += x.budget; d.r += x.actual; } });
    var ba = 0, ra = 0, budgetYear = 0; s.forEach(function (d, i) { budgetYear += d.b; if (i < refMonth) { ba += d.b; ra += d.r; } });
    var da = ba - ra, exA = ba ? ra / ba : NaN;
    var overMonths = closed.filter(function (m) { return s[m - 1].r > s[m - 1].b + 0.5; }).length;
    var u3 = closed.slice(-3), o3 = 0, r3 = 0; u3.forEach(function (m) { o3 += s[m - 1].b; r3 += s[m - 1].r; });
    var rf = 0; closed.forEach(function (m) { rf += s[m - 1].r; });
    var remaining = 12 - (closed.length ? closed[closed.length - 1] : 0), proj = rf + (u3.length ? r3 / u3.length : 0) * remaining, dProj = budgetYear - proj;
    var trend = o3 ? r3 / o3 : NaN;
    // packages
    var mp = sumBy(base, function (x) { return x.package; }, refMonth);
    var pk = Object.keys(mp).map(function (k) { return [k, mp[k].ba - mp[k].ra]; }).filter(function (x) { return Math.abs(x[1]) > 0.5; });
    var losses = pk.filter(function (x) { return x[1] < 0; }).sort(function (a, b) { return a[1] - b[1]; });
    var gains = pk.filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
    var totalLoss = losses.reduce(function (a, x) { return a + x[1]; }, 0);
    var name = F.account || (F.site && !useAccounts ? F.site : '') || F.department || F.division || 'Logistics';
    var top2 = losses.slice(0, 2), share = totalLoss ? top2.reduce(function (a, x) { return a + x[1]; }, 0) / totalLoss : 0;
    var title = name + ' is ' + money(Math.abs(da)) + (da >= 0 ? ' under' : ' over') + ' budget year to date';
    var summary = (losses.length ? top2.map(function (x) { return x[0]; }).join(' and ') + (top2.length > 1 ? ' account' : ' accounts') + ' for ' + pct(share) + ' of all overspend (' + money(-totalLoss) + '). ' : 'No package is over budget year to date. ') +
      (gains.length ? 'The largest saving comes from ' + gains[0][0] + ' (' + money(gains[0][1]) + '). ' : '') +
      'Over budget in ' + overMonths + ' of ' + closed.length + ' closed months.';
    function K(label, v, cls, note) { return h('div', { className: 'k' }, h('small', null, label), h('b', { className: cls || '' }, v), note ? h('i', null, note) : null); }
    var verdict = h('div', { className: 'verdict' }, h('h2', null, title), h('p', null, summary),
      h('div', { className: 'dkp' },
        K('YTD variance', money(da), da >= 0 ? 'pos' : 'neg', 'through ' + MONTHS[refMonth - 1] + ' ' + year),
        K('YTD budget used', pct(exA), exA <= 1 ? 'pos' : 'neg', 'actual ÷ budget'),
        K('Months over budget', overMonths + ' of ' + closed.length, overMonths > closed.length / 2 ? 'neg' : 'pos', 'closed months'),
        K('3-month trend', pct(trend), trend <= 1 ? 'pos' : 'neg', u3.length ? MONTHS[u3[0] - 1] + '–' + MONTHS[u3[u3.length - 1] - 1] + (isFinite(trend) && isFinite(exA) ? ': ' + (trend > exA ? 'worsening' : 'improving') : '') : ''),
        K('Full-year projection', money(proj), dProj >= 0 ? 'pos' : 'neg', (dProj >= 0 ? 'under by ' : 'over by ') + money(Math.abs(dProj)) + ' vs budget ' + money(budgetYear))));
    // diverging bars
    var rowsIn = losses.slice(0, 8).concat(gains.slice(0, 5));
    var mx = Math.max.apply(null, [1].concat(rowsIn.map(function (x) { return Math.abs(x[1]); })));
    var opportunityCard = h('div', { className: 'card' }, h('h2', null, 'Where the opportunities are'),
      h('p', { className: 'sub' }, 'YTD variance by package: overspend on the left, savings on the right.'),
      rowsIn.length ? rowsIn.map(function (x) { var v = x[1]; return h('div', { key: x[0], className: 'dv' }, h('span', null, x[0]),
        h('div', { className: 'l' }, v < 0 ? h('span', { style: { width: (-v / mx * 100).toFixed(1) + '%' } }) : null),
        h('div', { className: 'r' }, v > 0 ? h('span', { style: { width: (v / mx * 100).toFixed(1) + '%' } }) : null),
        h('b', { className: 'num ' + (v < 0 ? 'neg' : 'pos') }, money(v))); }) : h('p', { className: 'sub' }, 'No variance in the period.'));
    var trendCard = h('div', { className: 'card' }, h('h2', null, 'Cost trend'),
      h('div', { className: 'leg' }, h('span', null, h('i', { style: { background: 'var(--pos-c)' } }), 'Within budget'),
        h('span', null, h('i', { style: { background: 'var(--neg-c)' } }), 'Over budget'), h('span', null, h('i', { className: 'ln', style: { background: 'var(--accent)' } }), 'Budget (target, dashed)')),
      h(ComboChart, { series: series, bar: 'r', line: 'b', currentMonth: currentMonth, label: 'Monthly actual against budget' }));
    // heatmap
    var topP = Object.keys(mp).sort(function (a, b) { return Math.abs(mp[b].ba) - Math.abs(mp[a].ba); }).slice(0, 12);
    var cel = {}; base.forEach(function (x) { if (topP.indexOf(x.package) < 0) return; var k = x.package + '|' + x.month, c = cel[k] || (cel[k] = { b: 0, r: 0 }); c.b += x.budget; c.r += x.actual; });
    var u6 = closed.slice(-6);
    function classify(p) { var n = u6.filter(function (m) { var c = cel[p + '|' + m]; return c && c.r > c.b + 0.5; }).length;
      return n >= 4 ? ['c', 'Chronic', n] : n >= 2 ? ['r', 'Recurring', n] : n === 1 ? ['p', 'One-off', n] : ['p', 'On track', n]; }
    var ord = topP.map(function (p) { return [p, classify(p)]; }).sort(function (a, b) { return b[1][2] - a[1][2]; });
    var heatmap = h('div', { className: 'card' }, h('h2', null, 'Chronic or one-off problem?'),
      h('p', { className: 'sub' }, 'How far each package was over (orange) or under (green) budget in each closed month, in %. Chronic = over budget in 4 or more of the last 6 months; recurring = 2 or 3; one-off = 1.'),
      h('div', { className: 'scroll' }, h('table', { className: 'heatmap' },
        h('thead', null, h('tr', null, [h('th', { key: 'p' }, 'Package')].concat(closed.map(function (m) { return h('th', { key: m }, MONTHS[m - 1]); }), [h('th', { key: 'c' })]))),
        h('tbody', null, ord.map(function (q) { var p = q[0], c = q[1];
          return h('tr', { key: p }, [h('td', { key: 'n', className: 'nm' }, p)].concat(closed.map(function (m) {
            var x = cel[p + '|' + m]; if (!x || Math.abs(x.b) < 0.5) return h('td', { key: m }, '—');
            var v = (x.r - x.b) / Math.abs(x.b), a = Math.min(1, Math.abs(v) / 0.25);
            var color = v > 0 ? 'var(--neg-c)' : 'var(--pos-c)';
            return h('td', { key: m, title: p + ' · ' + MONTHS[m - 1] + ': Actual ' + usd(x.r) + ' | Budget ' + usd(x.b),
              style: { background: 'color-mix(in srgb, ' + color + ' ' + Math.round(12 + a * 70) + '%, transparent)', color: a > 0.6 ? '#fff' : 'var(--ink)' } }, (v > 0 ? '+' : '') + Math.round(v * 100));
          }), [h('td', { key: 'c', className: 'cl' }, h('span', { className: 'tag ' + c[0] }, c[1]))]));
        })))));
    // sites (exp_site)
    var siteTable;
    if (useAccounts) siteTable = h('p', { className: 'sub' }, 'The site ranking is not available with an Account filter (the account-level dataset has no site).');
    else {
      var me = {};
      base.forEach(function (x) { var a = me[x.site] || (me[x.site] = { b: 0, r: 0, ms: {} }); if (x.month <= refMonth) { a.b += x.budget; a.r += x.actual; }
        var q = a.ms[x.month] || (a.ms[x.month] = { b: 0, r: 0 }); q.b += x.budget; q.r += x.actual; });
      var arr = Object.keys(me).map(function (k) { return [k, me[k]]; }).filter(function (x) { return Math.abs(x[1].b) + Math.abs(x[1].r) > 0.5; })
        .sort(function (a, b) { return (a[1].b - a[1].r) - (b[1].b - b[1].r); });
      siteTable = h('div', { className: 'scroll' }, h('table', { className: 'sites' },
        h('thead', null, h('tr', null, ['Site', 'Variance YTD', '% Used', 'Months over budget', 'Monthly variance'].map(function (c, i) { return h('th', { key: i }, c); }))),
        h('tbody', null, arr.slice(0, 15).map(function (x) {
          var a = x[1], d = a.b - a.r, e2 = closed.filter(function (m) { return a.ms[m] && a.ms[m].r > a.ms[m].b + 0.5; }).length;
          var sp = []; for (var m = 1; m <= refMonth; m++) { var q = a.ms[m]; sp.push(q && Math.abs(q.b) > 0.5 && year * 100 + m < ymToday ? (q.r - q.b) / Math.abs(q.b) : null); }
          return h('tr', { key: x[0] },
            h('td', { className: 'nm', onClick: function () { upd('site', x[0]); }, title: 'Filter the page by this site' }, x[0]),
            h('td', { className: 'num ' + (d > 0.5 ? 'dp' : d < -0.5 ? 'dn' : '') }, usd(d)),
            h('td', { className: 'num' }, a.b ? pct(a.r / a.b) : '—'),
            h('td', { className: 'num' }, e2 + ' of ' + closed.length),
            h('td', null, h(Spark, { vals: sp })));
        }).concat(arr.length > 15 ? [h('tr', { key: '_m' }, h('td', { colSpan: 5, className: 'sub' }, '+ ' + (arr.length - 15) + ' more site(s). Filter by department to narrow the list.'))] : []))));
      var worst = arr.length && arr[0][1].b - arr[0][1].r < 0 ? arr[0][0] : '';
    }
    var sitesCard = h('div', { className: 'card' }, h('h2', null, worst ? 'Most challenged site: ' + worst : 'Sites in scope'),
      h('p', { className: 'sub' }, 'Sorted by YTD variance. Click a site to filter the page.'), siteTable);
    // accounts (exp_account)
    var accountRows = C.filter(function (x) { return (!F.division || x.division === F.division) && (!F.department || x.department === F.department) && (!F.package || x.package === F.package) && (!F.cost_type || x.cost_type === F.cost_type) && (!F.account || x.account === F.account); });
    var mc = sumBy(accountRows, function (x) { return x.account; }, refMonth);
    var ca = Object.keys(mc).map(function (k) { return [k, mc[k].ba - mc[k].ra]; }).filter(function (x) { return x[1] < -0.5; }).sort(function (a, b) { return a[1] - b[1]; }).slice(0, 10);
    var mxc = ca.length ? -ca[0][1] : 1;
    var accountsCard = h('div', { className: 'card' }, h('h2', null, 'Accounts with the largest overspend'),
      h('p', { className: 'sub' }, 'YTD variance through ' + MONTHS[refMonth - 1] + ' ' + year + (F.site && !useAccounts ? ' (ignores the Site filter: the account-level dataset has no site).' : '.')),
      !accountData.rows ? h('p', { className: 'sub' }, 'Loading accounts…') : ca.length ? h('div', { className: 'bars' }, ca.map(function (x) {
        return h('div', { key: x[0], className: 'bar' }, h('span', null, x[0]), h('div', { className: 'trk' }, h('span', { style: { width: (-x[1] / mxc * 100).toFixed(1) + '%' } })), h('b', { className: 'num neg' }, money(x[1])));
      })) : h('p', { className: 'sub' }, 'No account is over budget year to date.'));
    // ---------------- reference-month diagnostics
    var mr = refMonth, ma = refMonth - 1, partial = year * 100 + mr === ymToday, periodLabel = MONTHS[mr - 1] + ' ' + year;
    var tm = { b: 0, r: 0, aa: 0, ra: 0 }, pm = {};
    base.forEach(function (x) {
      if (x.month === mr) { tm.b += x.budget; tm.r += x.actual; tm.aa += x.actual_py; }
      if (x.month === ma) tm.ra += x.actual;
      if (x.month === mr || x.month === ma) { var a = pm[x.package] || (pm[x.package] = { b: 0, r: 0, ra: 0 }); if (x.month === mr) { a.b += x.budget; a.r += x.actual; } else a.ra += x.actual; }
    });
    var dm = tm.b - tm.r, exm = tm.b ? tm.r / tm.b : NaN, vsPrev = tm.ra ? tm.r / tm.ra - 1 : NaN, vsPriorYear = tm.aa ? tm.r / tm.aa - 1 : NaN;
    var varM = Object.keys(pm).map(function (k) { return [k, pm[k].b - pm[k].r]; }).filter(function (x) { return Math.abs(x[1]) > 0.5; });
    var overM = varM.filter(function (x) { return x[1] < 0; }).sort(function (a, b) { return a[1] - b[1]; });
    var savedM = varM.filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
    var totalOverM = overM.reduce(function (a, x) { return a + x[1]; }, 0);
    var changes = ma >= 1 ? Object.keys(pm).map(function (k) { return [k, -(pm[k].r - pm[k].ra)]; }).filter(function (x) { return Math.abs(x[1]) > 0.5; }) : [];
    var increased = changes.filter(function (x) { return x[1] < 0; }).sort(function (a, b) { return a[1] - b[1]; });
    var decreased = changes.filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
    function divg(rowsIn, inv) {
      var m2 = Math.max.apply(null, [1].concat(rowsIn.map(function (x) { return Math.abs(x[1]); })));
      return rowsIn.length ? rowsIn.map(function (x) { var v = x[1]; return h('div', { key: x[0], className: 'dv' }, h('span', null, x[0]),
        h('div', { className: 'l' }, v < 0 ? h('span', { style: { width: (-v / m2 * 100).toFixed(1) + '%' } }) : null),
        h('div', { className: 'r' }, v > 0 ? h('span', { style: { width: (v / m2 * 100).toFixed(1) + '%' } }) : null),
        h('b', { className: 'num ' + (v < 0 ? 'neg' : 'pos') }, inv ? (v < 0 ? '+' : '−') + money(Math.abs(v)) : money(v))); }) : h('p', { className: 'sub' }, 'No relevant change.');
    }
    var monthText = (overM.length ? overM[0][0] + ' explains ' + pct(totalOverM ? overM[0][1] / totalOverM : 0) + ' of the month’s overspend (' + money(overM[0][1]) + '). ' : 'No package went over budget this month. ') +
      (ma >= 1 && tm.ra ? 'Versus ' + MONTHS[ma - 1] + ', actual spend ' + (tm.r >= tm.ra ? 'rose ' : 'fell ') + money(Math.abs(tm.r - tm.ra)) + ' (' + sgn(vsPrev) + ')' +
        (increased.length && tm.r >= tm.ra ? ', driven by ' + increased[0][0] + ' (+' + money(-increased[0][1]) + ').' : '.') : '');
    var monthVerdict = h('div', { className: 'verdict month' },
      h('p', { className: 'eyebrow' }, 'Reference-month diagnostics · ' + periodLabel + (partial ? ' (month in progress: actuals still incomplete)' : '')),
      h('h2', null, 'In ' + periodLabel + ', ' + name + ' finished ' + money(Math.abs(dm)) + (dm >= 0 ? ' under' : ' over') + ' budget'),
      h('p', null, monthText),
      h('div', { className: 'dkp' },
        K('Month budget', money(tm.b), '', 'target'), K('Month actual', money(tm.r), '', partial ? 'partial' : 'actual'),
        K('Month variance', money(dm), dm >= 0 ? 'pos' : 'neg', 'budget − actual'), K('Month budget used', pct(exm), exm <= 1 ? 'pos' : 'neg', 'actual ÷ budget'),
        K(ma >= 1 ? 'Actual vs ' + MONTHS[ma - 1] : 'Actual vs prior month', isFinite(vsPrev) ? sgn(vsPrev) : '—', isFinite(vsPrev) ? (vsPrev <= 0 ? 'pos' : 'neg') : '', ma >= 1 ? MONTHS[ma - 1] + ': ' + money(tm.ra) : 'no prior month this year'),
        K('Actual vs ' + MONTHS[mr - 1] + ' ' + (year - 1), isFinite(vsPriorYear) ? sgn(vsPriorYear) : '—', isFinite(vsPriorYear) ? (vsPriorYear <= 0 ? 'pos' : 'neg') : '', tm.aa ? (year - 1) + ': ' + money(tm.aa) : 'no data')));
    var driversCard = h('div', { className: 'card' }, h('h2', null, 'What drove the month’s variance'),
      h('p', { className: 'sub' }, 'Month variance by package: overspend on the left, savings on the right.'), divg(overM.slice(0, 8).concat(savedM.slice(0, 5))));
    var changesCard = h('div', { className: 'card' }, h('h2', null, ma >= 1 ? 'What changed vs ' + MONTHS[ma - 1] : 'What changed vs the prior month'),
      h('p', { className: 'sub' }, 'Change in actual spend by package: increases on the left, decreases on the right.'),
      ma >= 1 ? divg(increased.slice(0, 8).concat(decreased.slice(0, 5)), true) : h('p', { className: 'sub' }, 'January has no prior month in the year.'));
    var siteTableM;
    if (useAccounts) siteTableM = h('p', { className: 'sub' }, 'Sites are not available with an Account filter (the account-level dataset has no site).');
    else {
      var em = {};
      base.forEach(function (x) { if (x.month !== mr && x.month !== ma) return; var a = em[x.site] || (em[x.site] = { b: 0, r: 0, ra: 0 }); if (x.month === mr) { a.b += x.budget; a.r += x.actual; } else a.ra += x.actual; });
      var am = Object.keys(em).map(function (k) { return [k, em[k]]; }).filter(function (x) { return Math.abs(x[1].b) + Math.abs(x[1].r) > 0.5; })
        .sort(function (a, b) { return (a[1].b - a[1].r) - (b[1].b - b[1].r); });
      var worstM = am.length && am[0][1].b - am[0][1].r < -0.5 ? am[0][0] : '';
      siteTableM = h('div', { className: 'scroll' }, h('table', { className: 'sites' },
        h('thead', null, h('tr', null, ['Site', 'Budget', 'Actual', 'Variance', ma >= 1 ? 'Actual vs ' + MONTHS[ma - 1] : 'Vs prior mo.'].map(function (c, i) { return h('th', { key: i }, c); }))),
        h('tbody', null, am.slice(0, 15).map(function (x) { var a = x[1], d = a.b - a.r, v = a.ra ? a.r / a.ra - 1 : NaN;
          return h('tr', { key: x[0] },
            h('td', { className: 'nm', onClick: function () { upd('site', x[0]); }, title: 'Filter the page by this site' }, x[0]),
            h('td', { className: 'num' }, usd(a.b)), h('td', { className: 'num' }, usd(a.r)),
            h('td', { className: 'num ' + (d > 0.5 ? 'dp' : d < -0.5 ? 'dn' : '') }, usd(d)),
            h('td', { className: 'num ' + (isFinite(v) ? (v > 0 ? 'neg' : 'pos') : '') }, isFinite(v) ? sgn(v) : '—')); }))));
    }
    var sitesMonthCard = h('div', { className: 'card' }, h('h2', null, worstM ? 'Site with the largest overspend this month: ' + worstM : 'Sites this month'),
      h('p', { className: 'sub' }, 'Sorted by month variance. Click a site to filter the page.'), siteTableM);
    var mcm = {}; accountRows.forEach(function (x) { if (x.month !== mr) return; var a = mcm[x.account] || (mcm[x.account] = { b: 0, r: 0 }); a.b += x.budget; a.r += x.actual; });
    var cam = Object.keys(mcm).map(function (k) { return [k, mcm[k].b - mcm[k].r]; }).filter(function (x) { return x[1] < -0.5; }).sort(function (a, b) { return a[1] - b[1]; }).slice(0, 10);
    var mxm = cam.length ? -cam[0][1] : 1;
    var accountsMonthCard = h('div', { className: 'card' }, h('h2', null, 'Accounts with the largest overspend this month'),
      h('p', { className: 'sub' }, 'How much each account spent over budget in ' + periodLabel + (F.site && !useAccounts ? ' (ignores the Site filter: the account-level dataset has no site).' : '.')),
      !accountData.rows ? h('p', { className: 'sub' }, 'Loading accounts…') : cam.length ? h('div', { className: 'bars' }, cam.map(function (x) {
        return h('div', { key: x[0], className: 'bar' }, h('span', null, x[0]), h('div', { className: 'trk' }, h('span', { style: { width: (-x[1] / mxm * 100).toFixed(1) + '%' } })), h('b', { className: 'num neg' }, money(x[1])));
      })) : h('p', { className: 'sub' }, 'No account went over budget this month.'));
    var seg = h('div', { className: 'seg', role: 'tablist', 'aria-label': 'Diagnostics period' },
      h('button', { className: mode === 'acm' ? 'on' : '', role: 'tab', 'aria-selected': mode === 'acm', onClick: function () { switchMode('acm'); } }, 'Year to date'),
      h('button', { className: mode === 'month' ? 'on' : '', role: 'tab', 'aria-selected': mode === 'month', onClick: function () { switchMode('month'); } }, 'Monthly'));
    return mode === 'month'
      ? h('div', null, seg, monthVerdict, h('div', { className: 'grid2' }, driversCard, changesCard), h('div', { className: 'grid2' }, sitesMonthCard, accountsMonthCard))
      : h('div', null, seg, verdict, h('div', { className: 'grid2' }, opportunityCard, trendCard), heatmap, h('div', { className: 'grid2' }, sitesCard, accountsCard));
  }

  return h('div', { className: 'exp' }, h('style', null, CSS),
    header,
    h('div', { className: 'tabs' },
      h('button', { className: 'tab' + (tab === 'summaryView' ? ' on' : ''), onClick: function () { switchTab('summaryView'); } }, 'Summary'),
      h('button', { className: 'tab' + (tab === 'dg' ? ' on' : ''), onClick: function () { switchTab('dg'); } }, 'Diagnostics')),
    filters, notices,
    tab === 'dg' ? diagnosticsView() : summaryView(),
    h('p', { className: 'footer' }, 'Source: synthetic demo data (expense_matrix) · ' + year + ' and ' + (year - 1) + ' · amounts in USD.'));
}

if (typeof module !== 'undefined' && module.exports) { module.exports = LogisticsExpensePage; module.exports.default = LogisticsExpensePage; }
if (typeof exports !== 'undefined') { exports.default = LogisticsExpensePage; }
LogisticsExpensePage;
