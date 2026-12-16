#!/usr/bin/env node
/** Build and headlessly verify fieldwork-project.json.gz for the Western Cape
 *  Drug-Resistant Tuberculosis (DR-TB, 2008–2013) worked example and Story Map
 *  against Fieldwork 0.232.0.
 */
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync, gzipSync} from 'node:zlib';
import {join} from 'node:path';
import {runInThisContext} from 'node:vm';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const FW = process.env.FIELDWORK || '/Users/hermantolentino/workspace/digitaltwin-ph/fieldwork-batch';

const {executeWorkflow, validateWorkflow} = await import(join(FW, 'build/core.js'));
const {dataTable, wideDataTable} = await import(join(FW, 'build/data-table.js'));
const {tidyLayout, crossings} = await import(join(FW, 'build/layout.js'));
const {projectDocument, readProjectDocument, workflowOfProject} = await import(join(FW, 'build/project-document.js'));
const {assignPayloadRefs, validateProject} = await import(join(FW, 'build/project.js'));
const {readNotes} = await import(join(FW, 'build/notes.js'));
const {readNoteImage, readNoteImagePayload, noteImageDigest} = await import(join(FW, 'build/note-image.js'));
const {WRITTEN_IN_WORKFLOW} = await import(join(FW, 'build/rulesets.js'));
const {defaultSpatialReference} = await import(join(FW, 'build/spatial-reference.js'));
const {boundaryFingerprint} = await import(join(FW, 'build/study-area.js'));
const {readStory} = await import(join(FW, 'build/story-map.js'));

globalThis.self = globalThis;
runInThisContext(readFileSync(join(FW, 'vendor/eye-21.1.24.js'), 'utf8'), {filename: 'eye.js'});
const reason = async input => (await eyereasoner.n3reasoner(input, undefined, {outputType: 'quads'}))
  .map(q => ({subject: q.subject.value, predicate: q.predicate.value, object: q.object.value}));

const sha256 = buf => createHash('sha256').update(buf).digest('hex');

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some(c => c !== '')) rows.push(row);
      row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return {headers: rows[0], rows: rows.slice(1)};
}

function loadCsv(relPath) {
  const full = join(REPO, relPath);
  const raw = readFileSync(full);
  const parsed = parseCsv(raw.toString('utf8'));
  return {filename: relPath, bytes: raw.length, sha256: sha256(raw), ...parsed};
}

function makeLongTableNode(id, label, file, {keys, valueField, unit, numericKeys}) {
  const base = dataTable({headers: file.headers, rows: file.rows}, {keys, valueField, unit});
  const table = numericKeys ? {...base, numericKeys} : base;
  return {
    id, type: 'table_input', x: 0, y: 0,
    params: {
      label, keys: table.keys, valueField: table.valueField, unit,
      ...(numericKeys ? {numericKeys} : {}),
      source: {filename: file.filename, bytes: file.bytes, sha256: file.sha256, rows: file.rows.length},
      data: table,
    },
  };
}

function makeWideTableNode(id, label, file, {subjectKeys, valueColumns, unit, measureKey = 'measure'}) {
  const base = wideDataTable({headers: file.headers, rows: file.rows}, {
    keys: subjectKeys, valueFields: valueColumns, measureKey, valueField: 'value', unit,
  });
  const table = {...base, wide: {measureKey, subjectKeys}};
  return {
    id, type: 'table_input', x: 0, y: 0,
    params: {
      label, keys: table.keys, valueField: table.valueField, unit,
      source: {filename: file.filename, bytes: file.bytes, sha256: file.sha256, rows: file.rows.length},
      data: table,
    },
  };
}

function makeAreaNodeFromGeo(id, label, relPath, meta) {
  const geo = JSON.parse(readFileSync(join(REPO, relPath), 'utf8'));
  const unitList = geo.features.map(f => ({
    id: f.properties.shapeID, name: f.properties.shapeName, geometry: f.geometry,
  }));
  const allRings = [];
  const unitParts = [];
  for (const u of unitList) {
    const polys = u.geometry.type === 'Polygon' ? [u.geometry.coordinates] : u.geometry.coordinates;
    for (const poly of polys) {
      allRings.push(poly);
      unitParts.push({id: u.id, name: u.name});
    }
  }
  const geometry = {type: 'MultiPolygon', coordinates: allRings};
  const vertexCount = allRings.reduce((n, poly) => n + poly.reduce((m, r) => m + r.length, 0), 0);
  return {
    id, type: 'study_area', x: 0, y: 0,
    params: {
      source: 'drawn',
      label,
      selectionMode: 'polygon',
      spatialReference: defaultSpatialReference(),
      geometry,
      boundary: {
        boundaryID: meta.boundaryID,
        unitID: unitList.map(u => u.id).join(' '),
        unitName: unitList.map(u => u.name).join(', '),
        source: meta.source,
        licence: meta.licence,
        licenceSource: meta.licenceSource,
        yearRepresented: meta.yearRepresented,
        canonical: meta.canonical,
        retrievedFrom: relPath,
        retrievedAt: '2026-12-16T10:10:00.000Z',
        units: unitParts,
        vertices: vertexCount,
        publishedHash: boundaryFingerprint(geometry),
      },
    },
  };
}

function makeClinicsPointNode(id, label, file) {
  const idx = Object.fromEntries(file.headers.map((h, i) => [h, i]));
  const features = file.rows.map((r, i) => ({
    type: 'Feature',
    id: `clinic-${i + 1}`,
    geometry: {type: 'Point', coordinates: [Number(r[idx.longitude]), Number(r[idx.latitude])]},
    properties: {
      location_code: r[idx.location_code],
      city: r[idx.city],
      subdistrict: r[idx.subdistrict],
      district: r[idx.district],
      small_clinic_under_20: r[idx.small_clinic_under_20],
      total_tested: Number(r[idx.total_tested]),
      rif_resistant: Number(r[idx.rif_resistant]),
      inh_resistant: Number(r[idx.inh_resistant]),
      mdr: Number(r[idx.mdr]),
    },
  }));
  return {
    id, type: 'point_input', x: 0, y: 0,
    params: {
      label,
      data: {type: 'FeatureCollection', features},
      sourceInfo: {
        format: 'CSV',
        description: '397 Western Cape laboratory clinic locations (222,748 confirmed TB records, 2008–2013), McIntosh et al. 2018 (Dryad CC0-1.0).',
      },
    },
  };
}

const wcMeta = {
  boundaryID: 'ZAF-ADM3-WC-25',
  source: 'OCHA ROSEA, South African Municipal Demarcation Board via geoBoundaries gbOpen (ZAF/ADM3)',
  licence: 'Creative Commons Attribution 3.0 Intergovernmental Organisations (CC BY 3.0 IGO)',
  licenceSource: 'https://data.humdata.org/dataset/cod-ab-zaf',
  yearRepresented: '2020',
  canonical: 'Local Municipality (Subdistrict)',
};

const writtenPin = (kind = 'table') => ({
  id: WRITTEN_IN_WORKFLOW, version: '1.0.0',
  title: 'Rules written in this workflow',
  inputs: [['subjects', kind]], output: kind,
});

const U_PCT = 'http://qudt.org/vocab/unit/PERCENT';
const edge = (id, from, to, port) => ({id, from, to, port});

function layoutWorkflow(wf) {
  const pos = tidyLayout(wf);
  return {...wf, nodes: wf.nodes.map(n => ({...n, x: pos.get(n.id)?.x ?? 0, y: pos.get(n.id)?.y ?? 0}))};
}

// Load clean CSV tables
const subCsv = loadCsv('data/western-cape-subdistricts.csv');
const clinicsCsv = loadCsv('data/western-cape-clinics.csv');
const annualTotalsCsv = loadCsv('data/western-cape-annual-totals.csv');
const annualPhenoCsv = loadCsv('data/western-cape-annual-phenotypes.csv');
const demoCsv = loadCsv('data/western-cape-demographics.csv');

// =========================================================================
// WORKFLOW 1: Subdistrict Burden, Spatial Clustering & Count vs. Rate Contrast
// =========================================================================
const wf1 = layoutWorkflow({
  schema: 'fieldwork/workflow/1',
  name: 'Where in the Western Cape is drug-resistant TB concentrated?',
  nodes: [
    makeAreaNodeFromGeo('wc_area', 'Western Cape (25 subdistricts, ZAF ADM3)', 'geo/western-cape-25-subdistricts.geojson', wcMeta),
    makeWideTableNode('sub_wide', 'Western Cape DR-TB by subdistrict (222,748 records)', subCsv, {
      subjectKeys: ['subdistrict', 'district'],
      valueColumns: ['total_tested', 'rif_resistant', 'inh_resistant', 'mdr', 'rif_mono', 'inh_mono'],
      unit: 'people',
    }),
    makeClinicsPointNode('clinics_pts', '397 Western Cape TB clinic locations (2008–2013)', clinicsCsv),
    {
      id: 'rif_rate', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Subdistrict rifampicin resistance (%)',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'rif_resistant', denominatorField: 'total_tested',
        groupBy: 'subdistrict', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1,
        numeratorPeriod: '2008–2013 (RIF-resistant laboratory records, lower bound)',
        denominatorVintage: '2008–2013 (confirmed TB records; 2020 ADM3 boundaries)',
      },
    },
    {
      id: 'rif_ci', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Subdistrict rifampicin resistance with 95% intervals',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'rif_resistant', denominatorField: 'total_tested',
        groupBy: 'subdistrict', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1, interval: true,
        numeratorPeriod: '2008–2013 (RIF-resistant laboratory records, lower bound)',
        denominatorVintage: '2008–2013 (confirmed TB records; Laingsburg n = 273 exact, others Wilson)',
      },
    },
    {
      id: 'mdr_rate', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Subdistrict MDR-TB (RIF+INH) (%)',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'mdr', denominatorField: 'total_tested',
        groupBy: 'subdistrict', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1,
        numeratorPeriod: '2008–2013 (MDR RIF+INH records, lower bound)',
        denominatorVintage: '2008–2013 (confirmed TB records; 2020 ADM3 boundaries)',
      },
    },
    {
      id: 'burden_rule', type: 'apply_ruleset', x: 0, y: 0,
      params: {
        label: 'Classify subdistrict RR-TB burden tier',
        ruleset: writtenPin('table'),
        parameters: {},
        authored: {
          title: 'Western Cape subdistrict rifampicin-resistance burden tiers',
          description: 'Groups the 25 subdistricts into High (>= 8% RIF), Elevated (5% to < 8% RIF), and Lower (< 5% RIF) tiers to separate high-rate rural hotspots from high-volume metro burden.',
          mustNotBeReadAs: 'All rates are conservative lower bounds because approximately half of confirmed TB patients lacked confirmatory DST and were coded 0. Lower percentage in City of Cape Town (4.35%) still represents 6,558 resistant records (63.6% of the provincial total).',
          parameters: [],
          fields: [{attribute: 'per 100 people', predicate: 'fwa:rifPct', kind: 'number', unit: U_PCT}],
          rules: [
            {any: [{all: [{field: 'fwa:rifPct', comparator: 'notLessThan', value: 8}]}],
              then: [{predicate: 'fwa:rifTier', column: 'rr_tb_tier', value: 'fwa:High_ge_8pct'}]},
            {any: [{all: [{field: 'fwa:rifPct', comparator: 'notLessThan', value: 5}, {field: 'fwa:rifPct', comparator: 'lessThan', value: 8}]}],
              then: [{predicate: 'fwa:rifTier', column: 'rr_tb_tier', value: 'fwa:Elevated_5_to_8pct'}]},
            {any: [{all: [{field: 'fwa:rifPct', comparator: 'lessThan', value: 5}]}],
              then: [{predicate: 'fwa:rifTier', column: 'rr_tb_tier', value: 'fwa:Lower_below_5pct'}]},
          ],
        },
      },
    },
    {
      id: 'join_rif', type: 'join_table_to_area', x: 0, y: 0,
      params: {label: 'Rifampicin resistance (%) on 25 subdistricts', keyField: 'subdistrict', normalisation: 'fuzzy'},
    },
    {
      id: 'moran_rif', type: 'spatial_autocorrelation', x: 0, y: 0,
      params: {label: 'Spatial clustering of subdistrict RR-TB (Moran’s I)', measure: 'value', valueField: 'per 100 people', shuffles: 999, seed: 20181216},
    },
    {
      id: 'join_mdr', type: 'join_table_to_area', x: 0, y: 0,
      params: {label: 'MDR-TB (%) on 25 subdistricts', keyField: 'subdistrict', normalisation: 'fuzzy'},
    },
    {
      id: 'map_rif', type: 'map_output', x: 0, y: 0,
      params: {
        label: 'Subdistrict RR-TB (%) and spatial clustering',
        mapTitle: 'Rifampicin-resistant TB (%) across 25 Western Cape subdistricts (2008–2013 lower bound)',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0, 222,748 records); 2020 ZAF ADM3 boundaries via geoBoundaries (CC BY 3.0 IGO).',
      },
    },
    {
      id: 'map_mdr', type: 'map_output', x: 0, y: 0,
      params: {
        label: 'Subdistrict MDR-TB (%) and 397 clinic locations',
        mapTitle: 'Multidrug-resistant TB (RIF+INH, %) across 25 subdistricts with 397 reporting clinics',
        sourceNote: '8,200 MDR records among 222,748 confirmed TB patients; Cape Town holds 65.3% of MDR counts while Matzikama (9.5%) and Cederberg (9.6%) have the highest rates.',
      },
    },
    {
      id: 'chart_rif_ci', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'Subdistrict RR-TB (%) with 95% confidence intervals',
        chartTitle: 'Rifampicin-resistant TB (%) with 95% confidence intervals across 25 subdistricts',
        subtitle: 'Rural West Coast (Matzikama 12.1%, Cederberg 10.8%) and Garden Route (Bitou 8.8%) stand far above Overberg (1.6–2.4%) and metro Cape Town (4.4%).',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0). Exact Clopper-Pearson for n < 300 (Laingsburg n = 273); Wilson score for n >= 300.',
      },
    },
    {
      id: 'tbl_burden', type: 'table_output', x: 0, y: 0,
      params: {label: 'Subdistrict RR-TB burden classification', inputMode: 'table'},
    },
  ],
  edges: [
    edge('e1', 'sub_wide', 'rif_rate', 'records'),
    edge('e2', 'sub_wide', 'rif_ci', 'records'),
    edge('e3', 'sub_wide', 'mdr_rate', 'records'),
    edge('e4', 'rif_rate', 'burden_rule', 'subjects'),
    edge('e5', 'burden_rule', 'tbl_burden', 'table'),
    edge('e6', 'rif_ci', 'chart_rif_ci', 'records'),
    edge('e7', 'rif_rate', 'join_rif', 'records'),
    edge('e8', 'wc_area', 'join_rif', 'area'),
    edge('e9', 'join_rif', 'moran_rif', 'polygons'),
    edge('e10', 'moran_rif', 'map_rif', 'polygons'),
    edge('e11', 'wc_area', 'map_rif', 'area'),
    edge('e12', 'mdr_rate', 'join_mdr', 'records'),
    edge('e13', 'wc_area', 'join_mdr', 'area'),
    edge('e14', 'join_mdr', 'map_mdr', 'polygons'),
    edge('e15', 'clinics_pts', 'map_mdr', 'points'),
    edge('e16', 'wc_area', 'map_mdr', 'area'),
  ],
});

// =========================================================================
// WORKFLOW 2: Resistance Phenotypes (RIF-Only Screening Gap) & Denominator Trap
// =========================================================================
const wf2 = layoutWorkflow({
  schema: 'fieldwork/workflow/1',
  name: 'What does rifampicin-only screening miss, and why did the percentage rise?',
  nodes: [
    makeWideTableNode('annual_wide', 'Annual Western Cape TB counts (2008–2013)', annualTotalsCsv, {
      subjectKeys: ['year', 'full_year'],
      valueColumns: ['total_tested', 'rif_resistant', 'inh_resistant', 'mdr', 'rif_mono', 'inh_mono'],
      unit: 'people',
    }),
    makeLongTableNode('annual_pheno', 'Annual TB records by resistance phenotype (2008–2013)', annualPhenoCsv, {
      keys: ['year', 'full_year', 'phenotype'],
      valueField: 'cases',
      unit: 'people',
    }),
    {
      id: 'yr_rif_ci', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Annual RIF resistance (%) with 95% intervals',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'rif_resistant', denominatorField: 'total_tested',
        groupBy: 'year', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1, interval: true,
        numeratorPeriod: '2008–2013 (2013 is a half-year)',
        denominatorVintage: '2008–2013 (Dryad Year.first.tested denominator)',
      },
    },
    {
      id: 'yr_inh_mono_ci', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Annual INH-monoresistance (%) — missed by RIF-only tests',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'inh_mono', denominatorField: 'total_tested',
        groupBy: 'year', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1, interval: true,
        numeratorPeriod: '2008–2013 (INH=1, RIF=0 records)',
        denominatorVintage: '2008–2013 (confirmed TB records, 2013 half-year)',
      },
    },
    {
      id: 'res_only', type: 'select_rows', x: 0, y: 0,
      params: {label: '14,387 resistant TB records (MDR, INH-mono, RIF-mono)', keyColumn: 'phenotype', values: ['MDR (RIF+INH)', 'INH-monoresistant', 'RIF-monoresistant']},
    },
    {
      id: 'pheno_totals', type: 'group_table', x: 0, y: 0,
      params: {label: 'Total resistant records by phenotype (2008–2013)', by: ['phenotype']},
    },
    {
      id: 'denom_by_yr', type: 'group_table', x: 0, y: 0,
      params: {label: 'Annual denominator: total confirmed TB records by year', by: ['year']},
    },
    {
      id: 'chart_yr_rif', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'Apparent rise in annual RIF% (4.2% → 6.5%)',
        chartTitle: 'Recorded rifampicin resistance (%) by year with 95% Wilson intervals (2008–2013)',
        subtitle: 'Read alongside the denominator chart: 2013 is a half-year and total records contract fourfold from 2008 to 2013.',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0, n = 222,748).',
      },
    },
    {
      id: 'chart_denom_drop', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'Denominator contraction: 58,744 (2008) → 14,786 (2013)',
        chartTitle: 'Annual laboratory denominator (total confirmed TB records) across 2008–2013',
        subtitle: 'Year.first.tested cohort truncation, 2011–2012 Xpert rollout, and mid-2013 cutoff shrink the denominator fourfold.',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0).',
      },
    },
    {
      id: 'chart_phenotypes', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'What RIF-only tests miss: 4,069 INH-monoresistant cases',
        chartTitle: '14,387 drug-resistant TB records split by resistance phenotype (2008–2013)',
        subtitle: 'INH-monoresistant TB (4,069 = 28.3% of all resistant records) is invisible to rifampicin-only screening and motivates katG + inhA testing.',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0).',
      },
    },
    {
      id: 'chart_yr_inh_mono', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'Annual INH-monoresistance (%) over time',
        chartTitle: 'Isoniazid-monoresistant TB (%) by year (RIF = 0, INH = 1; 2008–2013)',
        subtitle: 'Persistent 1.7–2.1% INH-monoresistance floor across all six years.',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0).',
      },
    },
  ],
  edges: [
    edge('e1', 'annual_wide', 'yr_rif_ci', 'records'),
    edge('e2', 'yr_rif_ci', 'chart_yr_rif', 'records'),
    edge('e3', 'annual_wide', 'yr_inh_mono_ci', 'records'),
    edge('e4', 'yr_inh_mono_ci', 'chart_yr_inh_mono', 'records'),
    edge('e5', 'annual_pheno', 'res_only', 'records'),
    edge('e6', 'res_only', 'pheno_totals', 'records'),
    edge('e7', 'pheno_totals', 'chart_phenotypes', 'records'),
    edge('e8', 'annual_pheno', 'denom_by_yr', 'records'),
    edge('e9', 'denom_by_yr', 'chart_denom_drop', 'records'),
  ],
});

// =========================================================================
// WORKFLOW 3: Age, Sex & Subdistrict Volume Profile (with Missingness Kept Visible)
// =========================================================================
const wf3 = layoutWorkflow({
  schema: 'fieldwork/workflow/1',
  name: 'How does rifampicin resistance vary by age, sex, and subdistrict scale?',
  nodes: [
    makeWideTableNode('demo_wide', 'Western Cape DR-TB by age band and sex (222,748 records)', demoCsv, {
      subjectKeys: ['age_group', 'sex'],
      valueColumns: ['total_tested', 'rif_resistant', 'inh_resistant', 'mdr'],
      unit: 'people',
    }),
    makeLongTableNode('sub_long', 'Subdistrict TB totals and clinic counts (25 municipalities)', subCsv, {
      keys: ['subdistrict', 'district', 'clinic_codes', 'rif_resistant', 'mdr'],
      valueField: 'total_tested',
      unit: 'people',
      numericKeys: {clinic_codes: 'clinics', rif_resistant: 'people', mdr: 'people'},
    }),
    {
      id: 'age_rif_ci', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Rifampicin resistance (%) by age group with 95% intervals',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'rif_resistant', denominatorField: 'total_tested',
        groupBy: 'age_group', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1, interval: true,
        numeratorPeriod: '2008–2013 (RIF-resistant records)',
        denominatorVintage: '2008–2013 (confirmed TB records; 19,084 missing age kept as Not recorded)',
      },
    },
    {
      id: 'sex_rif_ci', type: 'rate', x: 0, y: 0,
      params: {
        label: 'Rifampicin resistance (%) by sex with 95% intervals',
        source: 'table', tableForm: 'long', measureKey: 'measure',
        numeratorField: 'rif_resistant', denominatorField: 'total_tested',
        groupBy: 'sex', denominatorUnit: 'people', rateKind: 'proportion',
        multiplier: 100, minimumDenominator: 1, interval: true,
        numeratorPeriod: '2008–2013 (RIF-resistant records)',
        denominatorVintage: '2008–2013 (confirmed TB records; 11,391 Not recorded and 13 I kept visible)',
      },
    },
    {
      id: 'desc_sub', type: 'descriptive_statistics', x: 0, y: 0,
      params: {label: 'Distribution of subdistrict testing volume and MDR counts by district', columns: ['total_tested', 'mdr', 'clinic_codes'], by: 'district'},
    },
    {
      id: 'chart_age_rif', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'Rifampicin resistance (%) across age groups',
        chartTitle: 'Rifampicin-resistant TB (%) by age band with 95% confidence intervals (2008–2013)',
        subtitle: 'Includes 19,084 records with unrecorded age as their own stratum rather than silently dropping them.',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0).',
      },
    },
    {
      id: 'chart_sex_rif', type: 'chart_output', x: 0, y: 0,
      params: {
        label: 'Rifampicin resistance (%) by sex',
        chartTitle: 'Rifampicin-resistant TB (%) by recorded sex with 95% confidence intervals',
        subtitle: 'Exact Clopper-Pearson interval for Intersex / indeterminate (n = 13); Wilson intervals for Female, Male, and Not recorded.',
        sourceNote: 'McIntosh et al., PLoS Med 2018 (Dryad CC0-1.0).',
      },
    },
    {
      id: 'tbl_desc_sub', type: 'table_output', x: 0, y: 0,
      params: {label: 'Descriptive statistics of subdistrict TB scale by district', inputMode: 'table'},
    },
  ],
  edges: [
    edge('e1', 'demo_wide', 'age_rif_ci', 'records'),
    edge('e2', 'age_rif_ci', 'chart_age_rif', 'records'),
    edge('e3', 'demo_wide', 'sex_rif_ci', 'records'),
    edge('e4', 'sex_rif_ci', 'chart_sex_rif', 'records'),
    edge('e5', 'sub_long', 'desc_sub', 'records'),
    edge('e6', 'desc_sub', 'tbl_desc_sub', 'table'),
  ],
});

const workflows = [
  {key: 'western-cape-dr-tb-2018/w1', wf: wf1},
  {key: 'western-cape-dr-tb-2018/w2', wf: wf2},
  {key: 'western-cape-dr-tb-2018/w3', wf: wf3},
];

// =========================================================================
// HEADLESS EXECUTION & VERIFICATION OF ALL 3 WORKFLOWS
// =========================================================================
const results = {};
for (const {key, wf} of workflows) {
  const valid = validateWorkflow(wf);
  const cross = crossings(wf, new Map(wf.nodes.map(n => [n.id, {x: n.x, y: n.y}])));
  const res = await executeWorkflow(valid, reason);
  const unfinished = res.unfinished ?? [];
  const errors = res.errors ?? [];
  console.log(`\n[${key}] "${wf.name}" — crossings=${cross}, unfinished=${unfinished.length}, errors=${errors.length}`);
  if (unfinished.length || errors.length) {
    console.error('Unfinished:', unfinished);
    console.error('Errors:', errors);
    process.exit(1);
  }
  results[key] = res;
}

// Print key computed stats so Notes & Manual reflect exact live Fieldwork outputs
const w1Res = results['western-cape-dr-tb-2018/w1'];
const moranOut = w1Res.results?.get?.('moran_rif') ?? w1Res.results?.moran_rif ?? w1Res.values?.moran_rif;
console.log('\n[W1 result keys]', Object.keys(w1Res), 'moran keys:', moranOut ? Object.keys(moranOut) : null);
if (moranOut?.moran) {
  console.log('[Moran I on 25 Western Cape subdistricts RR-TB%]', JSON.stringify(moranOut.moran));
}
const w3Res = results['western-cape-dr-tb-2018/w3'];
const ageOut = w3Res.results?.get?.('age_rif_ci') ?? w3Res.results?.age_rif_ci ?? w3Res.values?.age_rif_ci;
const sexOut = w3Res.results?.get?.('sex_rif_ci') ?? w3Res.results?.sex_rif_ci ?? w3Res.values?.sex_rif_ci;
if (ageOut?.rows) console.log('[Age RIF% rows]', ageOut.rows.map(r => `${r.label}: ${r.numerator}/${r.denominator} = ${r.rate?.toFixed(2)}% [${r.lower?.toFixed(2)}-${r.upper?.toFixed(2)}%]`));
if (sexOut?.rows) console.log('[Sex RIF% rows]', sexOut.rows.map(r => `${r.label}: ${r.numerator}/${r.denominator} = ${r.rate?.toFixed(2)}% [${r.lower?.toFixed(2)}-${r.upper?.toFixed(2)}%]`));

// Load conceptual PNG diagrams for Explore stops
const images = {};
async function loadDiagram(filename, alt, caption) {
  const buf = readFileSync(join(REPO, 'notes', filename));
  const digest = sha256(buf);
  const payload = {kind: 'note-image', mime: 'image/png', data: `data:image/png;base64,${buf.toString('base64')}`};
  const checkedPayload = readNoteImagePayload(payload);
  if (!checkedPayload) throw new Error(`Image payload invalid for ${filename}`);
  const verifiedDigest = await noteImageDigest(checkedPayload);
  if (verifiedDigest !== digest) throw new Error(`Image digest mismatch for ${filename}`);
  images[digest] = checkedPayload;
  const meta = {sha256: digest, mime: 'image/png', bytes: buf.length, filename, alt, caption};
  if (!readNoteImage(meta)) throw new Error(`NoteImage metadata invalid for ${filename}`);
  return meta;
}

const d1 = await loadDiagram(
  '01-dr-tb-surveillance-to-genomics.png',
  'Two-stage architecture connecting Western Cape routine clinic DR-TB surveillance to multi-locus bacterial genomics',
  'Conceptual roadmap: Stage 1 maps routine clinic DST across 25 subdistricts and exposes INH-monoresistance missed by RIF-only tests; Stage 2 links H37Rv multi-locus mutation calling to diagnostic accuracy and masked SNP clusters.',
);
const d2 = await loadDiagram(
  '02-four-dr-tb-guardrails.png',
  'Four epidemiological guardrails for reading routine Western Cape DR-TB laboratory records',
  'Four methodological guardrails: lower-bound resistance floors, cohort denominator contraction, count-versus-rate geography, and transparent source-count / boundary-vintage reporting.',
);

// =========================================================================
// STORY MAP WRITTEN PARTS (project.publication)
// =========================================================================
const publication = {
  'role:storySubtitle': 'Mapping 222,748 confirmed tuberculosis laboratory records across 397 clinics and 25 local municipalities in South Africa’s Western Cape (2008–2013) — contrasting rural hotspots against metro volume, exposing INH-monoresistance missed by RIF-only screening, and auditing denominator contraction.',
  'role:storyIntroduction': [
    'When a tuberculosis control program maps drug resistance across a province, two traps wait immediately: **percentages hide absolute caseload**, and **rising annual percentages can come from a shrinking denominator**.',
    'This worked example analyzes **222,748** microbiologically confirmed TB laboratory records from **McIntosh et al. (*PLoS Med* 2018; Dryad CC0-1.0)** across **397** clinic codes and **25** local municipalities (`geoBoundaries ZAF ADM3`) in South Africa’s Western Cape Province (`2008–2013`) through three live, auditable workflows:',
    '1. **Where in the Western Cape is DR-TB concentrated?** Join all 25 municipalities, compute exact Clopper-Pearson (`n < 300`) and Wilson (`n >= 300`) 95% confidence intervals, test spatial clustering with queen-contiguity Moran’s I, and contrast metro clinic counts against rural rates.\n2. **What does rifampicin-only screening miss — and why did annual RIF% climb from 4.2% to 6.5%?** Separate MDR, RIF-monoresistant, and INH-monoresistant TB, then plot annual total laboratory denominators beside annual percentages.\n3. **How does rifampicin resistance vary by age, sex, and subdistrict scale?** Stratify all 222,748 records while keeping missing age (`19,084`) and sex (`11,391`) explicitly visible.',
    'Every data map and chart below is computed live from the bundled CC0 tables; scroll to **Explore** for two conceptual framework diagrams (including the Stage 2 bridge to multi-locus H37Rv bacterial genomics).',
  ].join('\n\n'),
  'role:conclusion': [
    'Auditing 222,748 routine Western Cape TB records across geography, phenotype, time, and demography yields four actionable lessons:',
    '- **Proportional hotspots sit on the rural West Coast and Garden Route, while absolute caseload sits in Cape Town.** Matzikama (**12.07% RIF, 9.50% MDR**) and Cederberg (**10.82% RIF, 9.64% MDR**) experience nearly **3×** Cape Town’s rate (**4.35% RIF, 3.55% MDR**), yet Cape Town’s **154 clinics** hold **67.7%** of all confirmed TB records (`150,870`) and **65.3%** of all MDR cases (`5,353 / 8,200`).\n- **Rifampicin-only screening misses 4,069 INH-monoresistant cases (`28.3%` of all 14,387 resistant records).** Another **2,118** records (`20.5%` of RR-TB) are RIF-monoresistant rather than MDR — making multi-locus testing (*rpoB*, minus-strand *katG*, *inhA* promoter) essential.\n- **Always plot the denominator beside a rising percentage.** Recorded RIF% rises from **4.22%** (`2008`) to **6.53%** (`2013`), while total records drop fourfold from **58,744** to **14,786** (half-year 2013 + first-test cohort truncation + Xpert rollout).\n- **Every rate here is a conservative lower bound.** Roughly half of confirmed TB patients lacked confirmatory LPA/culture DST and were coded `0`.',
  ].join('\n\n'),
  'role:storyAbout': [
    '**Fully open, lossless aggregation (CC0-1.0).** `scripts/prepare.py` aggregates all `222,748` Dryad rows (`geospatial_tb_south_africa_tab-delim.txt`, CC0-1.0) deterministically into clinic-year (`2,097` rows), clinic (`397` rows), subdistrict (`25` rows), annual phenotype (`24` rows), annual total (`6` rows), and demographic (`29` rows) CSVs — preserving exact province totals (`222,748` tested, `10,318` RIF, `12,269` INH, `8,200` MDR) with zero patient-identifying rows.',
    '**100% spatial match across 25 municipalities.** `geo/western-cape-25-subdistricts.geojson` is filtered from geoBoundaries `gbOpen` `ZAF/ADM3` snapshot `1c423398` (OCHA ROSEA / South African Municipal Demarcation Board, 2020 vintage, CC BY 3.0 IGO). All `597/597` raw clinic coordinates (`397` rounded clinic codes) and `222,748/222,748` records fell cleanly inside the 25 municipalities; the `2008–2013` data vs. `2020` boundary vintage gap is declared explicitly.',
    '**Upstream count discrepancies reported verbatim.** McIntosh et al. abstract reports `10,255 / 222,735` people; Table 1 reports `10,762 / 231,844` episodes (8,947 people had >1 episode); Dryad holds `10,318 / 222,748` rows (including 48 location codes with `< 20` records). No undocumented reconciliation is invented.',
  ].join('\n\n'),
  'role:storyCredits': [
    '**Primary surveillance dataset:** McIntosh AI, Jenkins HE, Horsburgh CR, Jones HE, Zunza M, Seddon JA, Schaaf HS, Hesseling AC, White LF. *Using routinely collected laboratory data to identify high rifampicin-resistant tuberculosis burden communities in the Western Cape Province, South Africa: A retrospective spatiotemporal analysis.* **PLoS Medicine** 2018;15(8):e1002638. doi:10.1371/journal.pmed.1002638 ([PMC6103505](https://pmc.ncbi.nlm.nih.gov/articles/PMC6103505/), **CC BY 4.0**). Dryad dataset: doi:10.5061/dryad.34hp52d (**CC0-1.0**).',
    '**Administrative boundaries:** geoBoundaries `gbOpen` `ZAF/ADM3` (OCHA ROSEA / South African Municipal Demarcation Board, 2020, **CC BY 3.0 IGO**).',
    '**Worked example licence:** CC0-1.0 for derived Dryad tables; CC BY 4.0 for narrative and diagrams; Apache-2.0 for scripts (see `LICENSE` and `NOTICE.txt`).',
  ].join('\n\n'),
};

const notes = [
  {
    kind: 'authored', id: 'ch1-rif-map', section: 'Results', fn: 'finding',
    text: [
      '**Rural West Coast hotspots vs. metro Cape Town burden (Part 1a):** Mapping 222,748 confirmed TB laboratory records onto the Western Cape’s **25 local municipalities** (`geoBoundaries ZAF ADM3`) exposes a sevenfold spatial gradient in recorded rifampicin resistance.',
      'The highest proportional risk clusters along the rural **West Coast** — **Matzikama (12.07%, 395 / 3,273)** and neighboring **Cederberg (10.82%, 229 / 2,116)** — followed by **Bitou (8.81%)** and **Mossel Bay (7.74%)** along the Garden Route. By contrast, Overberg municipalities (**Cape Agulhas 1.63%**, **Overstrand 2.01%**, **Theewaterskloof 2.44%**) sit more than fivefold lower.',
      'Queen-contiguity Moran’s I confirms strong positive spatial clustering across the 25 municipalities (**Moran’s I = 0.473, z = 3.87, permutation p = 0.001** across 999 shuffles, 104 links, 0 islands): **Matzikama** emerges as a **High-among-high** hotspot alongside Cederberg, while **Cape Agulhas, Overstrand, Theewaterskloof, and Breede Valley** form a **Low-among-low** coldspot cluster. Remember: approximately half of confirmed TB cases lacked confirmatory DST and were coded `0`, so every percentage on this map is a **conservative lower bound**.',
    ].join('\n\n'),
    about: 'map_rif',
  },
  {
    kind: 'authored', id: 'ch2-rif-ci', section: 'Results', fn: 'finding',
    text: [
      '**Precision across all 25 subdistricts — including small denominators (Part 1b):** Plotting every municipality with its **95% confidence interval** (`chart_rif_ci`) separates genuine rural hotspots from sampling noise.',
      'Matzikama (`11.0%–13.2%`) and Cederberg (`9.6%–12.2%`) sit cleanly above the provincial floor (`4.63%`) with tight Wilson intervals, while sparsely populated **Laingsburg** (`7 / 273 = 2.56%`, exact Clopper-Pearson `1.04%–5.21%`) and **Prince Albert** (`20 / 363 = 5.51%`, Wilson `3.59%–8.36%`) carry much wider uncertainty and are kept visible rather than dropped.',
    ].join('\n\n'),
    about: 'chart_rif_ci',
  },
  {
    kind: 'authored', id: 'ch3-count-vs-rate', section: 'Results', fn: 'finding',
    text: [
      '**Count vs. rate cartography — 397 clinics on the MDR map (Part 1c):** Layering all **397 reporting clinic codes** atop the MDR-TB (`RIF+INH`) choropleth (`map_mdr`) reveals a fundamental public-health resource allocation tension.',
      '**City of Cape Town** records **4.35% RIF** and **3.55% MDR** — below the provincial percentage — yet its **154 clinics** account for **150,870 of 222,748 confirmed TB records (67.7%)** and **5,353 of 8,200 MDR cases (65.3%)**. Control programs need both maps: rate maps locate transmission hotspots (West Coast and Garden Route), while count maps size treatment clinics and drug supply (Cape Town).',
    ].join('\n\n'),
    about: 'map_mdr',
  },
  {
    kind: 'authored', id: 'ch4-inh-mono', section: 'Results', fn: 'finding',
    text: [
      '**What rifampicin-only screening misses (Part 2a):** Splitting the **14,387** laboratory records with any recorded drug resistance across 2008–2013 (`chart_phenotypes`) exposes a major diagnostic blind spot:\n- **MDR (`RIF=1, INH=1`):** **8,200** records (**57.0%** of resistant TB)\n- **INH-monoresistant (`RIF=0, INH=1`):** **4,069** records (**28.3%** of resistant TB — **1.83%** of all confirmed TB)\n- **RIF-monoresistant (`RIF=1, INH=0`):** **2,118** records (**14.7%** of resistant TB — **20.5%** of all RR-TB)',
      'Because rapid rifampicin-only tests (such as Xpert MTB/RIF) detect only *rpoB* rifampicin resistance, those **4,069 isoniazid-monoresistant patients** test rifampicin-susceptible — motivating multi-locus molecular testing across *rpoB*, minus-strand *katG* (`S315T`), and the *inhA* promoter (`-15C>T`), which Stage 2 (Genomic Epidemiology Pack) brings directly into Fieldwork.',
    ].join('\n\n'),
    about: 'chart_phenotypes',
  },
  {
    kind: 'authored', id: 'ch5-yr-rif', section: 'Results', fn: 'finding',
    text: [
      '**An apparent 55% rise in rifampicin resistance? Read the next slide first (Part 2b):** Taken alone, annual recorded RIF resistance climbs sharply from **4.22%** (`2,478 / 58,744`) in 2008 and **3.98%** in 2009 to **6.17%** in 2012 and **6.53%** in 2013 (`chart_yr_rif`).',
      'Without inspecting the denominator behind those percentages, it is tempting to conclude that Western Cape rifampicin resistance surged by more than half in five years. Never interpret a surveillance percentage without plotting its denominator beside it.',
    ].join('\n\n'),
    about: 'chart_yr_rif',
  },
  {
    kind: 'authored', id: 'ch6-denom-trap', section: 'Results', fn: 'limitation',
    text: [
      '**The denominator-contraction trap (Part 2c):** Plotting annual total laboratory records (`chart_denom_drop`) immediately explains the visual jump: the denominator falls **nearly fourfold**, from **58,744** records in 2008 to **26,350** in 2012 and **14,786** in **2013 (a partial half-year)**.',
      'Three artifacts drive this contraction: (1) `Year.first.tested` anchors multi-episode patients to their earliest test year; (2) South Africa rolled out Xpert MTB/RIF in 2011–2012, shifting which patients received confirmatory LPA/culture DST; and (3) 2013 ends mid-year. We also report the upstream paper-vs-Dryad count gap verbatim without fabricating a reconciliation: abstract (`10,255 / 222,735` people), Table 1 (`10,762 / 231,844` episodes), and Dryad (`10,318 / 222,748` rows, keeping 48 small clinics with `< 20` records).',
    ].join('\n\n'),
    about: 'chart_denom_drop',
  },
  {
    kind: 'authored', id: 'ch7-age-sex', section: 'Results', fn: 'finding',
    text: [
      '**Demographic profile — and why missing age is NOT missing at random (Part 3):** Stratifying all 222,748 records by age band (`chart_age_rif`) and sex (`chart_sex_rif`) shows rifampicin resistance peaking among working-age adults (**25–34: 4.94%**, **35–44: 4.89%**) and lowest in children (**0–14: 2.36%**) and older adults (**65+: 2.70%**), while recorded Female (**4.68%**) and Male (**4.64%**) rates are nearly identical.',
      'Crucially, keeping incomplete records visible pays off immediately: the **19,084** records with unrecorded age (`8.6%`) carry **5.33% rifampicin resistance** — higher than every recorded age group! The **11,391** records missing sex (`4.13%`) and **13** coded `I` (`1/13 = 7.69%`, exact Clopper-Pearson interval) also remain visible rather than silently dropped.',
    ].join('\n\n'),
    about: 'chart_age_rif',
  },
  {
    kind: 'authored', id: 'explore-roadmap', section: 'Methods', fn: 'rationale',
    text: [
      '**1. Conceptual Roadmap: From Routine Clinic DST to Multi-Locus TB Genomics**',
      'Stage 1 (the 3 workflows in this project) extracts every spatial, temporal, and demographic lesson available in McIntosh et al.’s CC0 laboratory archive. Stage 2 will add the Genomic Epidemiology domain pack (H37Rv *rpoB* / *inhA* promoter / minus-strand *katG* / *gyrA* calling, WHO TB Catalogue rules, `Two-by-two` genotype-to-phenotype diagnostic accuracy, and resistance-masked `<= 5 SNP` clustering).',
    ].join('\n\n'),
    image: d1,
  },
  {
    kind: 'authored', id: 'explore-guardrails', section: 'Discussion', fn: 'limitation',
    text: [
      '**2. Four Guardrails for Reading Routine DR-TB Surveillance**',
      'Keep this checklist beside every clinic map and trend line: lower-bound floors when half of patients lack DST, denominator contraction and 2013 truncation, metro counts versus rural rates, and transparent reporting of upstream count gaps and the 2008–2013 vs. 2020 boundary vintage.',
    ].join('\n\n'),
    image: d2,
  },
];

const checkedNotes = readNotes(notes);
if (checkedNotes.notes.length !== notes.length) {
  throw new Error(`readNotes dropped ${notes.length - checkedNotes.notes.length} note(s)!`);
}

const story = {
  marks: [
    {id: 'ch1-rif-map', workflow: 'western-cape-dr-tb-2018/w1', node: 'map_rif', title: 'Part 1a · Subdistrict rifampicin resistance (%) and spatial clustering', note: 'ch1-rif-map', date: '2008-01-01', dateEnd: '2013-06-30', view: {lat: -33.2, lng: 20.4, zoom: 7}},
    {id: 'ch2-rif-ci', workflow: 'western-cape-dr-tb-2018/w1', node: 'chart_rif_ci', title: 'Part 1b · Exact & Wilson 95% confidence intervals across all 25 subdistricts', note: 'ch2-rif-ci'},
    {id: 'ch3-count-vs-rate', workflow: 'western-cape-dr-tb-2018/w1', node: 'map_mdr', title: 'Part 1c · Count vs. rate: 397 clinics layered on MDR-TB (%)', note: 'ch3-count-vs-rate', view: {lat: -33.9, lng: 18.6, zoom: 9}},
    {id: 'ch4-inh-mono', workflow: 'western-cape-dr-tb-2018/w2', node: 'chart_phenotypes', title: 'Part 2a · What RIF-only screening misses: 4,069 INH-monoresistant records', note: 'ch4-inh-mono'},
    {id: 'ch5-yr-rif', workflow: 'western-cape-dr-tb-2018/w2', node: 'chart_yr_rif', title: 'Part 2b · Apparent annual rise in RIF% (4.2% → 6.5%)', note: 'ch5-yr-rif', date: '2008-01-01', dateEnd: '2012-12-31'},
    {id: 'ch6-denom-trap', workflow: 'western-cape-dr-tb-2018/w2', node: 'chart_denom_drop', title: 'Part 2c · The denominator-contraction trap (58,744 → 14,786 in half-year 2013)', note: 'ch6-denom-trap', date: '2013-01-01', dateEnd: '2013-06-30'},
    {id: 'ch7-age-sex', workflow: 'western-cape-dr-tb-2018/w3', node: 'chart_age_rif', title: 'Part 3 · Rifampicin resistance across age bands (keeping 19,084 unrecorded visible)', note: 'ch7-age-sex'},
  ],
  explore: {
    notes: ['explore-roadmap', 'explore-guardrails'],
    views: {
      'explore-roadmap': {lat: -33.2, lng: 20.4, zoom: 7},
      'explore-guardrails': {lat: -31.8, lng: 18.6, zoom: 8},
    },
  },
};

const validStory = readStory(story, workflows.map(w => w.key));
if (!validStory || validStory.marks.length !== 7 || validStory.explore?.notes.length !== 2) {
  throw new Error('Story failed readStory validation!');
}

const now = '2026-12-16T10:15:00.000Z';
const project = {
  schema: 'fieldwork/project/2',
  id: 'western-cape-dr-tb-2018',
  name: 'Drug-resistant tuberculosis in the Western Cape, South Africa (2008–2013)',
  subject: '222,748 confirmed TB laboratory records across 397 clinics and 25 local municipalities (McIntosh et al., PLoS Med 2018, CC0-1.0)',
  targets: ['story-map'],
  workflows: workflows.map(({key}) => key),
  createdAt: now,
  changedAt: now,
  notes,
  publication,
  story: validStory,
};

const validatedProject = validateProject(project);
if (validatedProject.notes?.length !== notes.length) throw new Error('validateProject dropped notes!');
if (validatedProject.story?.marks?.length !== 7 || validatedProject.story?.explore?.notes?.length !== 2) {
  throw new Error('validateProject dropped story items!');
}

const doc = projectDocument(validatedProject, workflows.map(({key, wf}) => {
  const copy = structuredClone(wf);
  assignPayloadRefs(copy);
  return {key, document: copy};
}), images);

const gz = gzipSync(Buffer.from(JSON.stringify(doc)), {level: 9});
const outPath = join(REPO, 'fieldwork-project.json.gz');
writeFileSync(outPath, gz);
console.log(`\nWrote ${outPath}: ${gz.length.toLocaleString('en')} bytes (sha256: ${sha256(gz)})`);

// =========================================================================
// FULL ROUND-TRIP VERIFICATION OF SAVED fieldwork-project.json.gz
// =========================================================================
const decompressed = JSON.parse(gunzipSync(readFileSync(outPath)).toString('utf8'));
const readBack = readProjectDocument(decompressed);
const projectBack = validateProject(readBack.project);
if (readBack.workflows.length !== 3) throw new Error('Expected 3 workflows on readBack');
if (Object.keys(readBack.images ?? {}).length !== 2) throw new Error('Expected 2 images on readBack');
if (projectBack.notes?.length !== notes.length) throw new Error('Round-trip lost notes!');
for (let i = 0; i < readBack.workflows.length; i++) {
  const hydrated = workflowOfProject(readBack, i);
  const valid = validateWorkflow(hydrated);
  const res = await executeWorkflow(valid, reason);
  if (res.unfinished?.length || res.errors?.length) {
    throw new Error(`Round-trip workflow ${i + 1} failed execution!`);
  }
}
console.log(`Round-trip verified: validateProject OK (${projectBack.notes.length} notes, 2 diagrams, ${projectBack.story.marks.length} chapters, ${projectBack.story.explore.notes.length} Explore stops); 3/3 hydrated workflows executed cleanly.`);
