# Western Cape Drug-Resistant Tuberculosis (2008–2013) — Fieldwork Worked Example

A reproducible spatial and epidemiological Fieldwork worked example built from **222,748** microbiologically confirmed tuberculosis laboratory records across **397** clinics and **25** local municipalities in South Africa’s Western Cape Province (`2008–2013`), derived from **McIntosh et al. (*PLoS Med* 2018; Dryad CC0-1.0)** and **geoBoundaries `ZAF/ADM3` (CC BY 3.0 IGO)**.

## What is inside (`Stage 1`, runnable offline in Fieldwork `0.232+`)
- **Workflow 1 — Subdistrict burden & spatial hotspots:** Maps RIF-resistant and MDR-TB rates with exact Clopper-Pearson (`n < 300`) and Wilson (`n >= 300`) 95% confidence intervals across all 25 Western Cape municipalities, computes queen-contiguity **Moran’s I = 0.473** (`z = 3.87`, permutation `p = 0.001`), and layers all 397 clinics to contrast rural proportional hotspots (**Matzikama 12.07%**, **Cederberg 10.82%**) against metro caseload (**City of Cape Town 150,870 records = 67.7%**).
- **Workflow 2 — Resistance phenotypes & the denominator-contraction trap:** Quantifies **4,069 INH-monoresistant records** (`28.3%` of all `14,387` resistant TB) missed by rifampicin-only screening, and plots the fourfold annual denominator drop (`58,744` in `2008` → `14,786` in half-year `2013`) right beside the apparent rise in RIF% (`4.22%` → `6.53%`).
- **Workflow 3 — Age, sex & subdistrict scale (missingness kept visible):** Shows working-age peak (`25–34: 4.94%`), near-identical Female (`4.68%`) vs. Male (`4.64%`) rates, and reveals that `19,084` records with unrecorded age carry the highest RIF resistance (`5.33%`).

**Stage 2 (planned for Fieldwork `0.233` Genomic Epidemiology Pack):** Multi-locus *M. tuberculosis* H37Rv mutation calling (`rpoB`, `inhA_promoter -15C>T`, minus-strand `katG S315T`, `gyrA`), WHO TB Catalogue ruleset compilation, `Two-by-two` genotype–phenotype diagnostic accuracy against CRyPTIC CC BY DST, and resistance-masked `<= 5 SNP` clustering.

## Rebuilding from raw inputs
```bash
python3 scripts/prepare.py --source-dir ../data-downloads/western-cape-dr-tb-2026-12-09
node scripts/render-diagrams.mjs
node scripts/build-project.mjs
```

## Provenance & Licences
- Laboratory surveillance data: **McIntosh et al., *PLoS Med* 2018** (`doi:10.1371/journal.pmed.1002638`, Dryad `doi:10.5061/dryad.34hp52d`), **CC0-1.0**.
- Administrative boundaries: **geoBoundaries `gbOpen` `ZAF/ADM3`** (OCHA ROSEA / Municipal Demarcation Board, 2020), **CC BY 3.0 IGO**.
- Narrative, Story Map & conceptual diagrams: **CC BY 4.0**.
- Build scripts (`scripts/`): **Apache-2.0**. See `LICENSE`, `NOTICE.txt`, and `provenance.json`.
