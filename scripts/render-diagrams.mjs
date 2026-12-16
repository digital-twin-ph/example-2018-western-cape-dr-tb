#!/usr/bin/env node
/**
 * Render 2 crisp portrait (580px, 2x HiDPI = 1160px) conceptual diagrams for the
 * Western Cape Drug-Resistant Tuberculosis (DR-TB) Story Map.
 *
 * Principle: ONLY conceptual frameworks (surveillance-to-genomics arc and
 * epistemic guardrails) live as static diagrams in notes/. Every data chart and
 * map (subdistrict rates & 95% CIs, Moran's I, annual phenotype & denominator
 * trends, demographic breakdown) is generated LIVE by the Fieldwork workflows.
 */
import {chromium} from '/Users/hermantolentino/workspace/digitaltwin-ph/fieldwork-batch/node_modules/playwright/index.mjs';
import {mkdirSync, statSync} from 'node:fs';
import {join} from 'node:path';

const OUT = new URL('../notes', import.meta.url).pathname;
mkdirSync(OUT, {recursive: true});

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 580px;
    background: #fcfcfb;
    color: #162129;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .card {
    width: 580px;
    padding: 24px 24px 20px 24px;
    background: #fcfcfb;
    border: 1.5px solid #d5dfe3;
    border-radius: 14px;
  }
  .eyebrow {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #0e5a4f;
    margin-bottom: 6px;
  }
  h1 {
    font-size: 22px;
    line-height: 1.22;
    font-weight: 800;
    color: #10202b;
    margin-bottom: 8px;
  }
  .lead {
    font-size: 14.5px;
    line-height: 1.48;
    color: #364754;
    margin-bottom: 16px;
  }
  .step {
    background: #ffffff;
    border: 1.5px solid #d5dfe3;
    border-radius: 10px;
    padding: 13px 15px;
    margin-bottom: 10px;
  }
  .step.accent { border-left: 5px solid #0072B2; }
  .step.teal { border-left: 5px solid #009E73; }
  .step.amber { border-left: 5px solid #D55E00; }
  .step.purple { border-left: 5px solid #CC79A7; }
  .step-tag {
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #4b5c68;
    margin-bottom: 4px;
  }
  .step h2 {
    font-size: 16px;
    font-weight: 700;
    color: #10202b;
    margin-bottom: 4px;
  }
  .step p {
    font-size: 13.5px;
    line-height: 1.45;
    color: #33434f;
  }
  .arrow {
    text-align: center;
    font-size: 16px;
    font-weight: 800;
    color: #6b7d8a;
    margin: -4px 0 6px 0;
  }
  .footer {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid #e2e8ec;
    font-size: 12px;
    color: #536572;
  }
`;

const DIAGRAMS = [
  {
    file: '01-dr-tb-surveillance-to-genomics.png',
    html: `
      <div class="card">
        <div class="eyebrow">Conceptual Architecture · Two-Stage DR-TB Investigation</div>
        <h1>From Routine Clinic DST to Multi-Locus TB Genomics</h1>
        <p class="lead">Routine laboratory surveillance locates where drug resistance concentrates and exposes what single-drug screening misses; multi-locus genomics tests which mutations drive resistance and whether cases share local transmission.</p>

        <div class="step accent">
          <div class="step-tag">Stage 1 · Workflow 1 (Active in 0.232)</div>
          <h2>1. Clinic Points → 25 Subdistricts → Rates &amp; Spatial Hotspots</h2>
          <p>Map 222,748 confirmed TB records across 397 Western Cape clinic codes into 25 local municipalities, compute exact Clopper-Pearson / Wilson 95% intervals, and test clustering with Moran’s I and Kulldorff’s space-time scan.</p>
        </div>
        <div class="arrow">↓</div>

        <div class="step amber">
          <div class="step-tag">Stage 1 · Workflow 2 (Active in 0.232)</div>
          <h2>2. Four Resistance Phenotypes &amp; Denominator Audit</h2>
          <p>Separate MDR (RIF+INH), RIF-monoresistant, and INH-monoresistant TB with transparent rules. Track annual denominators alongside percentages so cohort truncation and partial-year 2013 data never masquerade as an epidemic surge.</p>
        </div>
        <div class="arrow">↓</div>

        <div class="step teal">
          <div class="step-tag">Stage 2 · Genomic Epi Pack (Planned for 0.233)</div>
          <h2>3. Multi-Locus Calling &amp; Genotype–Phenotype Accuracy</h2>
          <p>Align M. tuberculosis targets to H37Rv (rpoB + CDS, inhA promoter −15C&gt;T, katG − strand, gyrA + CDS), apply WHO TB Catalogue rules, and measure sensitivity, specificity, PPV, and NPV against culture DST in Two-by-two.</p>
        </div>
        <div class="arrow">↓</div>

        <div class="step purple">
          <div class="step-tag">Stage 2 · Genomic Epi Pack (Planned for 0.233)</div>
          <h2>4. Resistance-Masked SNP Clustering (≤ 5 SNPs)</h2>
          <p>Mask convergent drug-resistance loci before computing pairwise SNP links and shaping transmission networks — separating local MDR/pre-XDR spread from independent de novo resistance.</p>
        </div>

        <div class="footer">Fieldwork worked example: Western Cape DR-TB (McIntosh et al., PLoS Med 2018, CC0-1.0; ZAF ADM3, CC BY 3.0 IGO).</div>
      </div>
    `,
  },
  {
    file: '02-four-dr-tb-guardrails.png',
    html: `
      <div class="card">
        <div class="eyebrow">Methodological Guardrails · Read Before Interpreting Maps</div>
        <h1>Four Ways Routine DR-TB Surveillance Misleads</h1>
        <p class="lead">Every chart and choropleth in this project carries four built-in honesty checks grounded in the source laboratory archive and McIntosh et al. (2018).</p>

        <div class="step amber">
          <div class="step-tag">Guardrail 1 · Testing Completeness</div>
          <h2>Percentages Are Lower Bounds, Not True Prevalence</h2>
          <p>Roughly half of microbiologically confirmed TB patients lacked confirmatory LPA or culture DST and were coded 0 (not resistant). The provincial 4.6% RIF and 3.7% MDR figures are conservative floors.</p>
        </div>

        <div class="step accent">
          <div class="step-tag">Guardrail 2 · Denominator Contraction</div>
          <h2>Rising Percent Does Not Automatically Mean Rising Burden</h2>
          <p>Annual records fall from 58,744 (2008) to 26,350 (2012) and 14,786 (2013 half-year) while RIF% climbs from 4.2% to 6.5%. First-test cohort truncation, Xpert rollout, and 2013 censoring shrink the denominator.</p>
        </div>

        <div class="step teal">
          <div class="step-tag">Guardrail 3 · Count vs. Rate Cartography</div>
          <h2>Absolute Burden and Proportional Risk Live in Different Places</h2>
          <p>City of Cape Town holds 67.7% of all confirmed TB records (150,870) and 65% of MDR cases, yet rural West Coast municipalities (Matzikama 12.1% RIF, Cederberg 10.8% RIF) experience nearly 3× the proportional risk.</p>
        </div>

        <div class="step purple">
          <div class="step-tag">Guardrail 4 · Source Reconciliation &amp; Vintage</div>
          <h2>Report Upstream Count Gaps and Boundary Vintage Openly</h2>
          <p>Abstract (10,255 / 222,735 people), Table 1 (10,762 / 231,844 episodes), and Dryad (10,318 / 222,748 rows) differ slightly; all three are reported verbatim alongside the 2008–2013 data vs. 2020 boundary vintage gap.</p>
        </div>

        <div class="footer">All live charts, rates, CIs, Moran’s I, and Kulldorff scans in this project are reproducible directly from bundled CC0 tables.</div>
      </div>
    `,
  },
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 580, height: 900}, deviceScaleFactor: 2});
  for (const d of DIAGRAMS) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body>${d.html}</body></html>`);
    const card = page.locator('.card');
    const outPath = join(OUT, d.file);
    await card.screenshot({path: outPath});
    console.log(`rendered ${d.file} (${statSync(outPath).size.toLocaleString()} bytes)`);
  }
} finally {
  await browser.close();
}
