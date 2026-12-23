# Western Cape Drug-Resistant Tuberculosis (2008–2013 & Cape Town WGS) — Fieldwork Worked Example

A reproducible spatial, epidemiological, and bacterial genomic epidemiology worked example for Fieldwork (`0.232+`), pairing **222,748** microbiologically confirmed Western Cape tuberculosis laboratory records across **397** clinics and **25** local municipalities (**McIntosh et al., *PLoS Med* 2018; Dryad CC0-1.0** + **geoBoundaries `ZAF/ADM3`, CC BY 3.0 IGO**) with **448** whole-genome-sequenced *Mycobacterium tuberculosis* isolates from **University of Cape Town (CRyPTIC Site 20, *PLoS Biol* 2022, CC BY 4.0)** anchored to **NCBI RefSeq H37Rv (`NC_000962.3`, Public Domain)**.

## What is inside (6 offline-runnable workflows + 10-chapter Story Map)

### Stage 1 — Routine Clinic Surveillance (`222,748` records, 2008–2013)
- **Workflow 1 — Subdistrict burden & spatial hotspots:** Maps RIF-resistant and MDR-TB rates with exact Clopper-Pearson (`n < 300`) and Wilson (`n >= 300`) 95% confidence intervals across all 25 Western Cape municipalities, computes queen-contiguity **Moran’s I = 0.473** (`z = 3.87`, permutation `p = 0.001`), and layers all 397 clinics to contrast rural proportional hotspots (**Matzikama 12.07%**, **Cederberg 10.82%**) against metro caseload (**City of Cape Town 150,870 records = 67.7%**, **5,353 / 8,200 MDR = 65.3%**).
- **Workflow 2 — Resistance phenotypes & the denominator-contraction trap:** Quantifies **4,069 INH-monoresistant records** (`28.3%` of all `14,387` resistant TB) missed by rifampicin-only screening, and plots the fourfold annual denominator drop (`58,744` in `2008` → `14,786` in half-year `2013`) right beside the apparent rise in RIF% (`4.22%` → `6.53%`).
- **Workflow 3 — Age, sex & subdistrict scale (missingness kept visible):** Shows working-age peak (`25–34: 4.94%`), near-identical Female (`4.68%`) vs. Male (`4.64%`) rates, and reveals that `19,084` records with unrecorded age carry the highest RIF resistance (`5.33%`).
- **Workflow 6 — Does rifampicin resistance differ by sex, once age is allowed for?** Standardizes each sex's
  rifampicin resistance directly by age group (Fieldwork's Rate with a denominator): each sex's rate in every age group,
  weighted by everyone tested in that age group (Total within groups over `data/western-cape-demographics.csv`), with
  Fay and Feuer's gamma 95% interval. Female `4.68%` crude becomes `4.67%` (`4.52%–4.81%`), Male `4.64%` becomes
  `4.64%` (`4.51%–4.76%`): age explains none of the small difference between them. Sex not recorded moves most,
  `4.13%` to `3.77%` (`3.37%–4.22%`), because `38.5%` of its records also have no age recorded,
  against `8.6%` of everyone, and that age group has the highest resistance.
  Intersex / indeterminate people (13 records) were tested in five of the eight age groups, so they have no
  standardized figure: a missing age group is not a rate of zero. The age group `Not recorded` is a stratum like any
  other, as the file has it. Built through the Fieldwork interface by `tests/western-cape-tb-age-standardized.browser.mjs`
  in Fieldwork, every figure checked against scipy 1.18.1; `scripts/build-project.mjs` does not build it, so rebuilding
  the project with that script drops it.

### Stage 2 — Multi-Locus Bacterial Genomic Epidemiology (`448` Cape Town genomes, CRyPTIC Site 20)
- **Workflow 4 — Multi-locus WHO TB rules, `DA1.2` diagnostic accuracy & Lineage 2 Beijing concentration:** Evaluates whole-token (`containsToken`) WHO TB Mutation Catalogue 2nd ed. Group 1 rules across *rpoB* RRDR (`+`), minus-strand *katG* (`-`), *inhA* promoter (`+`), and *gyrA* QRDR (`+`, explicitly excluding benign `S95T` present in `405/448 = 90.4%` of isolates) against UKMYC6 microdilution phenotypic DST under `Study design` (`diagnostic-accuracy`, `DA1.2` — withholding PPV and NPV honestly):
  - **`rpoB` RRDR vs. RIF DST (`n = 439`):** **Se = 85.71%** (`36/42`, exact 95% CI `71.46%–94.57%`), **Sp = 98.24%** (`390/397`, Wilson `96.41%–99.14%`). All `7/7` phenotypic "false positives" carry borderline WHO Group 1 **`rpoB L452P`** (`MIC 0.12–0.25 mg/L < 0.5 mg/L` ECOFF), while `2/6` RRDR "false negatives" carry non-RRDR **`rpoB V170F`** outside the 81 bp RRDR.
  - **INH DST (`n = 436`):** Adding *inhA* promoter (`-15C>T`, `-17G>T`) to *katG* `S315T` lifts sensitivity by **+41.5 points** from **31.71%** (`13/41`, `Sp = 100.0%`) to **73.17%** (`30/41`, `Sp = 99.49%`).
  - **Fluoroquinolones (`gyrA`):** Flags **7 real Lineage 2 Beijing pre-XDR isolates** (`A90V` × 3, `D94G` × 3, `S91P` × 1; `6/7 LEV-R`) while cleanly ignoring all `405` benign `S95T`-only isolates.
  - **Lineage contrast (`n = 439`):** **Lineage 2 Beijing** carries **14.29% RIF-R** (`25/175`) and **9.14% MDR** (`16/175`) versus **5.74% RIF-R** (`14/244`) and **0.82% MDR** (`2/244`) in **Lineage 4** — an **11-fold concentration of MDR-TB**.
- **Workflow 5 — Resistance-masked core-SNP transmission clustering (`64` DR-TB isolates × `5,066` sites):** Computes pairwise SNP distances with full *rpoB*, *katG*, *inhA*, and *gyrA* loci masked out: at **`<= 5` SNPs** (Walker et al. 2013), **17 links** connect **20 clustered DR-TB isolates (`31.3%`)** into **8 clusters** — led by a **6-isolate Lineage 4.4.1.1 `rpoB D435F` MNV outbreak cluster** (`2–5 SNPs`) plus **seven 2-isolate pairs (`0–2 SNPs`)**, including a **0-SNP `rpoB V170F` pair** and a **1-SNP Lineage 2.2.1 pre-XDR-TB pair**. Relaxing to `<= 12` SNPs expands cleanly to **39 links**.

## Rebuilding from raw inputs
```bash
python3 scripts/prepare.py --source-dir ../data-downloads/western-cape-dr-tb-2026-12-09
node scripts/render-diagrams.mjs
node scripts/build-project.mjs
```

## Provenance & Licences
- Routine laboratory surveillance data (`Workflows 1–3`): **McIntosh et al., *PLoS Med* 2018** (`doi:10.1371/journal.pmed.1002638`, Dryad `doi:10.5061/dryad.34hp52d`), **CC0-1.0**.
- Cape Town WGS + UKMYC6 DST cohort (`Workflows 4–5`): **CRyPTIC Consortium, *PLoS Biol* 2022** (`doi:10.1371/journal.pbio.3001721`; Site 20, University of Cape Town, 448 isolates keyed by ENA `ERS*`), **CC BY 4.0**.
- Reference genome & resistance catalogue: **NCBI RefSeq H37Rv `NC_000962.3`** (**U.S. Public Domain**); **WHO TB Mutation Catalogue 2nd ed. (2023)** (**ODC-By v1.0**).
- Administrative boundaries: **geoBoundaries `gbOpen` `ZAF/ADM3`** (OCHA ROSEA / Municipal Demarcation Board, 2020), **CC BY 3.0 IGO**.
- Narrative, Story Map & conceptual diagrams: **CC BY 4.0**.
- Build scripts (`scripts/`): **Apache-2.0**. See `LICENSE`, `NOTICE.txt`, and `provenance.json`.
