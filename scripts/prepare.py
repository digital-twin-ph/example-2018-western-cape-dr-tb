#!/usr/bin/env python3
"""Deterministic data and boundary preparation for the Western Cape Drug-Resistant
Tuberculosis (2008–2013) worked example (`example-2018-western-cape-dr-tb`).

Inputs (pinned):
- McIntosh et al., PLoS Med 2018 (doi:10.1371/journal.pmed.1002638), Dryad doi:10.5061/dryad.34hp52d
  (`geospatial_tb_south_africa_tab-delim.txt`, CC0-1.0, 222,748 rows).
- geoBoundaries gbOpen snapshot 1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc:
  ZAF/ADM3 (213 local municipalities, filtered to Western Cape's 25 municipalities, CC BY 3.0 IGO).

Usage:
  python3 scripts/prepare.py --source-dir ../data-downloads/western-cape-dr-tb-2026-12-09
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
GEO_DIR = ROOT / "geo"

# Western Cape's 25 local municipalities / subdistricts mapped to their 6 district municipalities
WC_DISTRICTS: dict[str, str] = {
    "City of Cape Town": "City of Cape Town",
    "Bergrivier": "West Coast",
    "Cederberg": "West Coast",
    "Matzikama": "West Coast",
    "Saldanha Bay": "West Coast",
    "Swartland": "West Coast",
    "Breede Valley": "Cape Winelands",
    "Drakenstein": "Cape Winelands",
    "Langeberg": "Cape Winelands",
    "Stellenbosch": "Cape Winelands",
    "Witzenberg": "Cape Winelands",
    "Cape Agulhas": "Overberg",
    "Overstrand": "Overberg",
    "Swellendam": "Overberg",
    "Theewaterskloof": "Overberg",
    "Bitou": "Garden Route",
    "George": "Garden Route",
    "Hessequa": "Garden Route",
    "Kannaland": "Garden Route",
    "Knysna": "Garden Route",
    "Mossel Bay": "Garden Route",
    "Oudtshoorn": "Garden Route",
    "Beaufort West": "Central Karoo",
    "Laingsburg": "Central Karoo",
    "Prince Albert": "Central Karoo",
}


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def round_coords(obj, digits=5):
    if isinstance(obj, list):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), digits) for x in obj[:2]]
        return [round_coords(x, digits) for x in obj]
    return obj


def pip_ring(x: float, y: float, ring: list) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-30) + xi):
            inside = not inside
        j = i
    return inside


def pip_geom(x: float, y: float, geom: dict) -> bool:
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    for poly in polys:
        if pip_ring(x, y, poly[0]):
            if not any(pip_ring(x, y, hole) for hole in poly[1:]):
                return True
    return False


def age_band(raw: str) -> str:
    s = raw.strip()
    if not s or s.upper() == "NA":
        return "Not recorded"
    v = float(s)
    if v < 15:
        return "0-14"
    if v < 25:
        return "15-24"
    if v < 35:
        return "25-34"
    if v < 45:
        return "35-44"
    if v < 55:
        return "45-54"
    if v < 65:
        return "55-64"
    return "65+"


def sex_label(raw: str) -> str:
    s = raw.strip().upper()
    if s == "F":
        return "Female"
    if s == "M":
        return "Male"
    if s == "I":
        return "Intersex / indeterminate (I)"
    return "Not recorded"


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]) -> dict:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    return {
        "file": str(path.relative_to(ROOT)),
        "bytes": path.stat().st_size,
        "sha256": sha256_file(path),
        "rows": len(rows),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source-dir",
        type=Path,
        default=ROOT.parent / "data-downloads" / "western-cape-dr-tb-2026-12-09",
    )
    args = parser.parse_args()
    src = args.source_dir
    tb_path = src / "geospatial_tb_south_africa_tab-delim.txt"
    adm3_path = src / "geoBoundaries-ZAF-ADM3_simplified.geojson"
    s3_path = src / "supplement" / "S3_Text.docx"

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    GEO_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Extract Western Cape's 25 ADM3 municipalities from geoBoundaries ZAF ADM3
    adm3 = json.loads(adm3_path.read_text(encoding="utf-8"))
    wc_features = []
    for feat in sorted(adm3["features"], key=lambda x: x["properties"]["shapeName"]):
        name = feat["properties"]["shapeName"].strip()
        if name not in WC_DISTRICTS:
            continue
        wc_features.append({
            "type": "Feature",
            "properties": {
                "shapeID": feat["properties"]["shapeID"],
                "shapeName": name,
                "district": WC_DISTRICTS[name],
                "shapeGroup": "ZAF",
                "shapeType": "ADM3",
                "boundarySource": "OCHA ROSEA, South African Municipal Demarcation Board via geoBoundaries gbOpen (2020)",
                "boundaryLicense": "CC-BY-3.0-IGO",
            },
            "geometry": {
                "type": feat["geometry"]["type"],
                "coordinates": round_coords(feat["geometry"]["coordinates"], 5),
            },
        })
    assert len(wc_features) == 25, f"Expected 25 Western Cape municipalities, got {len(wc_features)}"

    wc_geo_path = GEO_DIR / "western-cape-25-subdistricts.geojson"
    wc_geo_path.write_text(
        json.dumps({"type": "FeatureCollection", "features": wc_features}, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )

    # 2. Stream all 222,748 laboratory rows and assign every clinic coordinate to its municipality
    pip_cache: dict[tuple[float, float], str] = {}
    clinic_yr: dict[tuple, list[int]] = defaultdict(lambda: [0, 0, 0, 0, 0, 0, 0])  # n, rif, inh, mdr, rif_m, inh_m, neither
    clinic_tot: dict[tuple, list[int]] = defaultdict(lambda: [0, 0, 0, 0, 0, 0, 0])
    clinic_city: dict[tuple, str] = {}
    clinic_loc_counts: dict[str, int] = defaultdict(int)
    sub_tot: dict[str, list[int]] = {name: [0, 0, 0, 0, 0, 0, 0] for name in WC_DISTRICTS}
    sub_clinics: dict[str, set[str]] = defaultdict(set)
    yr_pheno: dict[tuple[str, str], int] = defaultdict(int)
    yr_tot: dict[str, int] = defaultdict(int)
    demo_agg: dict[tuple[str, str, str], list[int]] = defaultdict(lambda: [0, 0, 0, 0, 0, 0, 0])
    age_sex_2x2: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0, 0, 0])  # n, rif, inh, mdr

    total_rows = 0
    with tb_path.open(encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            total_rows += 1
            loc = r["Location"].strip()
            city = r["City"].strip()
            yr = r["Year.first.tested"].strip()
            lat = float(r["Latitude"])
            lon = float(r["Longitude"])
            rif = 1 if r["RIF.test"].strip() == "1" else 0
            inh = 1 if r["INH.test"].strip() == "1" else 0
            mdr = 1 if (rif and inh) else 0
            rif_m = 1 if (rif and not inh) else 0
            inh_m = 1 if (inh and not rif) else 0
            neither = 1 if (not rif and not inh) else 0

            coord = (lon, lat)
            if coord not in pip_cache:
                hit = None
                for feat in wc_features:
                    if pip_geom(lon, lat, feat["geometry"]):
                        hit = feat["properties"]["shapeName"]
                        break
                if hit is None:
                    raise RuntimeError(f"Unmatched clinic coordinate: {loc} ({lon}, {lat})")
                pip_cache[coord] = hit
            sub = pip_cache[coord]

            clinic_loc_counts[loc] += 1
            sub_clinics[sub].add(loc)
            ckey = (loc, sub, WC_DISTRICTS[sub], round(lat, 5), round(lon, 5))
            clinic_city[ckey] = city
            cykey = (*ckey, yr)

            vec = (1, rif, inh, mdr, rif_m, inh_m, neither)
            for bucket in (clinic_yr[cykey], clinic_tot[ckey], sub_tot[sub]):
                for i in range(7):
                    bucket[i] += vec[i]

            pheno = "MDR (RIF+INH)" if mdr else "RIF-monoresistant" if rif_m else "INH-monoresistant" if inh_m else "No resistance recorded"
            yr_pheno[(yr, pheno)] += 1
            yr_tot[yr] += 1

            ab = age_band(r["Age"])
            sx = sex_label(r["Sex"])
            d_bucket = demo_agg[(yr, ab, sx)]
            for i in range(7):
                d_bucket[i] += vec[i]
            b2 = age_sex_2x2[(ab, sx)]
            b2[0] += 1; b2[1] += rif; b2[2] += inh; b2[3] += mdr

    assert total_rows == 222748, f"Expected 222748 rows, got {total_rows}"

    # 3. Emit CSVs
    file_records = []

    # 3a. Clinic-by-year table (2,603 rows — lossless spatial-temporal sufficient statistics)
    cy_rows = []
    for (loc, sub, dist, lat, lon, yr), v in sorted(clinic_yr.items()):
        cy_rows.append({
            "location_code": loc,
            "city": clinic_city[(loc, sub, dist, lat, lon)],
            "subdistrict": sub,
            "district": dist,
            "year": yr,
            "full_year": "no" if yr == "2013" else "yes",
            "latitude": f"{lat:.5f}",
            "longitude": f"{lon:.5f}",
            "small_clinic_under_20": "yes" if clinic_loc_counts[loc] < 20 else "no",
            "total_tested": v[0],
            "rif_resistant": v[1],
            "inh_resistant": v[2],
            "mdr": v[3],
            "rif_mono": v[4],
            "inh_mono": v[5],
            "neither_recorded": v[6],
        })
    file_records.append(write_csv(
        DATA_DIR / "western-cape-clinic-years.csv",
        list(cy_rows[0].keys()),
        cy_rows,
    ))

    # 3b. Clinic-level totals (597 unique coordinate points — clean clinic map & scan)
    ct_rows = []
    for (loc, sub, dist, lat, lon), v in sorted(clinic_tot.items()):
        ct_rows.append({
            "location_code": loc,
            "city": clinic_city[(loc, sub, dist, lat, lon)],
            "subdistrict": sub,
            "district": dist,
            "latitude": f"{lat:.5f}",
            "longitude": f"{lon:.5f}",
            "small_clinic_under_20": "yes" if clinic_loc_counts[loc] < 20 else "no",
            "total_tested": v[0],
            "rif_resistant": v[1],
            "inh_resistant": v[2],
            "mdr": v[3],
            "rif_mono": v[4],
            "inh_mono": v[5],
            "neither_recorded": v[6],
        })
    file_records.append(write_csv(
        DATA_DIR / "western-cape-clinics.csv",
        list(ct_rows[0].keys()),
        ct_rows,
    ))

    # 3c. Subdistrict summary (25 rows — exact point-in-polygon aggregates matching ZAF ADM3 shapeName)
    sub_rows = []
    for name in sorted(WC_DISTRICTS):
        v = sub_tot[name]
        sub_rows.append({
            "subdistrict": name,
            "district": WC_DISTRICTS[name],
            "clinic_codes": len(sub_clinics[name]),
            "total_tested": v[0],
            "rif_resistant": v[1],
            "inh_resistant": v[2],
            "mdr": v[3],
            "rif_mono": v[4],
            "inh_mono": v[5],
            "neither_recorded": v[6],
        })
    file_records.append(write_csv(
        DATA_DIR / "western-cape-subdistricts.csv",
        list(sub_rows[0].keys()),
        sub_rows,
    ))

    # 3d. Annual phenotypes (24 rows: 6 years x 4 phenotypes)
    phenos = ["MDR (RIF+INH)", "RIF-monoresistant", "INH-monoresistant", "No resistance recorded"]
    ap_rows = []
    for yr in sorted(yr_tot):
        for ph in phenos:
            ap_rows.append({
                "year": yr,
                "year_date": f"{yr}-01-01",
                "full_year": "no" if yr == "2013" else "yes",
                "phenotype": ph,
                "cases": yr_pheno[(yr, ph)],
                "year_total": yr_tot[yr],
            })
    file_records.append(write_csv(
        DATA_DIR / "western-cape-annual-phenotypes.csv",
        list(ap_rows[0].keys()),
        ap_rows,
    ))

    # 3e. Annual totals (6 rows — wide format for direct Rate + Chart + denominator tracking)
    ay_rows = []
    for yr in sorted(yr_tot):
        mdr = yr_pheno[(yr, "MDR (RIF+INH)")]
        rif_m = yr_pheno[(yr, "RIF-monoresistant")]
        inh_m = yr_pheno[(yr, "INH-monoresistant")]
        nei = yr_pheno[(yr, "No resistance recorded")]
        ay_rows.append({
            "year": yr,
            "full_year": "no" if yr == "2013" else "yes",
            "total_tested": yr_tot[yr],
            "rif_resistant": mdr + rif_m,
            "inh_resistant": mdr + inh_m,
            "mdr": mdr,
            "rif_mono": rif_m,
            "inh_mono": inh_m,
            "neither_recorded": nei,
        })
    file_records.append(write_csv(
        DATA_DIR / "western-cape-annual-totals.csv",
        list(ay_rows[0].keys()),
        ay_rows,
    ))

    # 3f. Demographics (age_group x sex summary, 2008–2013)
    age_order = ["0-14", "15-24", "25-34", "35-44", "45-54", "55-64", "65+", "Not recorded"]
    sex_order = ["Female", "Male", "Intersex / indeterminate (I)", "Not recorded"]
    dm_rows = []
    for ab in age_order:
        for sx in sex_order:
            if (ab, sx) not in age_sex_2x2:
                continue
            n, rif, inh, mdr = age_sex_2x2[(ab, sx)]
            dm_rows.append({
                "age_group": ab,
                "sex": sx,
                "total_tested": n,
                "rif_resistant": rif,
                "inh_resistant": inh,
                "mdr": mdr,
            })
    file_records.append(write_csv(
        DATA_DIR / "western-cape-demographics.csv",
        list(dm_rows[0].keys()),
        dm_rows,
    ))

    # 3g. Boundary name map
    bmap_rows = []
    for feat in wc_features:
        p = feat["properties"]
        name = p["shapeName"]
        bmap_rows.append({
            "subdistrict": name,
            "district": p["district"],
            "geoboundaries_shapeName": name,
            "geoboundaries_shapeID": p["shapeID"],
            "admin_level": "ADM3",
            "clinic_codes": len(sub_clinics[name]),
            "laboratory_records": sub_tot[name][0],
            "match_kind": "exact-point-in-polygon",
        })
    bmap_rec = write_csv(GEO_DIR / "boundary-name-map.csv", list(bmap_rows[0].keys()), bmap_rows)

    geo_rec = {
        "file": str(wc_geo_path.relative_to(ROOT)),
        "bytes": wc_geo_path.stat().st_size,
        "sha256": sha256_file(wc_geo_path),
        "features": len(wc_features),
    }

    # 4. Write provenance.json
    archives = [
        {
            "file": tb_path.name,
            "url": "https://datadryad.org/dataset/doi:10.5061/dryad.34hp52d",
            "bytes": tb_path.stat().st_size,
            "sha256": sha256_file(tb_path),
            "licence": "CC0-1.0",
        },
        {
            "file": adm3_path.name,
            "url": "https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/ZAF/ADM3/geoBoundaries-ZAF-ADM3_simplified.geojson",
            "bytes": adm3_path.stat().st_size,
            "sha256": sha256_file(adm3_path),
            "licence": "CC-BY-3.0-IGO",
        },
    ]
    if s3_path.exists():
        archives.append({
            "file": s3_path.name,
            "url": "https://journals.plos.org/plosmedicine/article/file?type=supplementary&id=10.1371/journal.pmed.1002638.s004",
            "bytes": s3_path.stat().st_size,
            "sha256": sha256_file(s3_path),
            "licence": "CC-BY-4.0",
        })

    provenance = {
        "schema": "fieldwork/example-provenance/1",
        "retrieved": "2026-12-09",
        "prepared": "2026-12-16",
        "title": "Drug-Resistant Tuberculosis in the Western Cape, South Africa (2008–2013)",
        "source": "https://datadryad.org/dataset/doi:10.5061/dryad.34hp52d",
        "publisher": "PLoS Medicine (PMC6103505), Dryad (doi:10.5061/dryad.34hp52d), and geoBoundaries (gbOpen ZAF/ADM3)",
        "doi": "10.1371/journal.pmed.1002638",
        "data_doi": "10.5061/dryad.34hp52d",
        "authors": [
            "McIntosh, Avery I.",
            "Jenkins, Helen E.",
            "Horsburgh, C. Robert",
            "Jones, Hayley E.",
            "Zunza, Moleen",
            "Seddon, James A.",
            "Schaaf, H. Simon",
            "Hesseling, Anneke C.",
            "White, Laura F.",
            "and collaborators",
        ],
        "archives": archives,
        "licence": {
            "stated": "CC0-1.0 for laboratory surveillance data derived from McIntosh et al. 2018 (Dryad doi:10.5061/dryad.34hp52d); CC-BY-4.0 for accompanying methods/S3 Text and diagrams; CC-BY-3.0-IGO for South Africa ADM3 local municipality boundaries (OCHA ROSEA / South African Municipal Demarcation Board via geoBoundaries); Apache-2.0 for scripts/.",
            "note": "Zero patient-identifying records are bundled: all 222,748 Dryad rows are aggregated losslessly to clinic-by-year, subdistrict, annual phenotype, and age-by-sex counts. No GADM non-commercial polygons and no CC-BY-NC-SA WHO PDF tables are redistributed.",
        },
        "derivation": (
            "Deterministic build via scripts/prepare.py from Dryad geospatial_tb_south_africa_tab-delim.txt (222,748 rows, "
            "597 unique clinic coordinates, 397 location codes) and geoBoundaries ZAF ADM3 snapshot 1c423398 filtered to the "
            "25 Western Cape local municipalities (City of Cape Town + 24 municipalities across 6 districts). Every clinic "
            "coordinate (597/597) and every laboratory record (222,748/222,748) fell cleanly inside one of the 25 municipalities. "
            "Upstream count gaps preserved and reported without fabrication: McIntosh abstract reports 10,255 RIF-resistant people "
            "of 222,735; Table 1 reports 10,762 resistant episodes of 231,844; Dryad holds 10,318 rows with RIF.test = 1 of 222,748 "
            "(including 48 location codes with < 20 rows, flagged in small_clinic_under_20 = yes). Approximately half of confirmed TB "
            "cases lacked confirmatory LPA/culture DST and were coded 0, making resistance percentages lower bounds; 2013 is a half-year."
        ),
        "files": [*file_records, geo_rec, bmap_rec],
    }
    (ROOT / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {total_rows:,} records -> {len(cy_rows):,} clinic-year rows, {len(ct_rows)} clinics, {len(sub_rows)} subdistricts.")
    print(f"GeoJSON size: {wc_geo_path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
