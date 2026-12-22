"""Generate the synthetic expense matrix (budget vs actual) used by the dashboard.

Everything here is invented: sites, codes, accounts, amounts and patterns.
"""
import csv
import math
import random
from pathlib import Path

SEED = 7
REPORT_YEAR = 2026
AS_OF_MONTH, AS_OF_SHARE = 12, 0.46          # December is still in progress
UPDATED_AT = "2026-12-15 06:00:00"
OUT = Path(__file__).resolve().parents[1] / "data" / "expense_matrix.csv"

# division, department, site code, site name, relative size
SITES = [
    ("Warehousing", "Central DC", "1010", "Riverbend DC", 3.0),
    ("Warehousing", "Regional DCs", "1120", "Lakemont DC", 1.5),
    ("Warehousing", "Regional DCs", "1130", "Harborview DC", 1.2),
    ("Warehousing", "Regional DCs", "1140", "Cedar Flats DC", 0.9),
    ("Distribution", "Distribution North", "2110", "Pinecrest Depot", 1.1),
    ("Distribution", "Distribution North", "2120", "Frostfield Depot", 0.8),
    ("Distribution", "Distribution North", "2130", "Elk Hollow Depot", 0.6),
    ("Distribution", "Distribution South", "2210", "Sunmeadow Depot", 1.3),
    ("Distribution", "Distribution South", "2220", "Palm Ridge Depot", 0.9),
    ("Distribution", "Distribution South", "2230", "Dry Creek Depot", 0.5),
    ("Distribution", "Distribution Coast", "2310", "Seabrook Depot", 1.0),
    ("Distribution", "Distribution Coast", "2320", "Gullwing Depot", 0.7),
    ("Line Haul", "Line Haul East", "3110", "Millbrook Hub", 1.4),
    ("Line Haul", "Line Haul East", "3120", "Foxglen Hub", 0.8),
    ("Line Haul", "Line Haul West", "3210", "Stonegate Hub", 1.6),
    ("Line Haul", "Line Haul West", "3220", "Copperline Hub", 0.7),
]

# package: (cost type, monthly base by division (Warehousing, Distribution, Line Haul), 2026 drift, accounts and shares)
PACKAGES = {
    "Personnel & Benefits": ("Fixed", (310, 140, 90), 0.99, {"Salaries": .62, "Benefits": .24, "Overtime": .14}),
    "Temporary Labor": ("Variable", (60, 22, 0), 1.01, {"Agency Workers": .8, "Seasonal Staff": .2}),
    "Third-Party Freight": ("Variable", (0, 260, 330), 0.985, {"Contract Carriers": .7, "Spot Freight": .22, "Tolls": .08}),
    "Fleet & Vehicles": ("Variable", (12, 85, 120), 1.09, {"Fuel": .56, "Vehicle Maintenance": .28, "Tires": .16}),
    "Rent & Leases": ("Fixed", (95, 24, 16), 0.995, {"Building Rent": .8, "Equipment Leases": .2}),
    "Facility Maintenance": ("Variable", (34, 9, 6), 0.95, {"Building Repairs": .55, "Equipment Repairs": .45}),
    "Utilities": ("Fixed", (30, 7, 5), 0.97, {"Electricity": .82, "Water": .18}),
    "Packaging & Supplies": ("Variable", (42, 6, 0), 0.96, {"Stretch Film": .4, "Pallets": .42, "Labels": .18}),
    "Security & Cleaning": ("Fixed", (28, 8, 7), 0.995, {"Security Services": .6, "Cleaning Services": .4}),
    "IT & Telecom": ("Fixed", (18, 5, 4), 0.92, {"Software Licenses": .65, "Connectivity": .35}),
    "Operating Losses": ("Variable", (16, 12, 9), 1.00, {"Damaged Goods": .6, "Shortages": .4}),
    "Travel": ("Variable", (3, 4, 3), 0.88, {"Lodging": .55, "Transportation": .45}),
}
DIVISIONS = ("Warehousing", "Distribution", "Line Haul")


def rows():
    rnd = random.Random(SEED)
    # company-wide monthly shock per package, so some overspends are one-off and others persist
    shock = {(p, m): rnd.gauss(1, 0.008 if v[0] == "Fixed" else 0.045)
             for p, v in PACKAGES.items() for m in range(1, 13)}
    for div, dep, code, site, size in SITES:
        site_bias = rnd.gauss(1, 0.025)
        for pack, (ctype, base, drift, accounts) in PACKAGES.items():
            monthly = base[DIVISIONS.index(div)] * 1000 * size
            if not monthly:
                continue
            swing = 0.03 if ctype == "Fixed" else 0.10
            noise = 0.015 if ctype == "Fixed" else 0.06
            local = rnd.gauss(1, noise)
            for account, share in accounts.items():
                for year in (REPORT_YEAR - 1, REPORT_YEAR):
                    growth = 0.94 if year < REPORT_YEAR else 1.0
                    for month in range(1, 13):
                        season = 1 + swing * math.sin((month - 6) / 12 * 2 * math.pi)
                        if month >= 10 and ctype == "Variable":
                            season += 0.06                      # peak season
                        budget = monthly * share * growth * season
                        actual = budget * site_bias * local * rnd.gauss(1, noise)
                        if year == REPORT_YEAR:
                            actual *= drift * shock[pack, month]
                            if pack == "Third-Party Freight" and month >= 8:
                                actual *= 1.12                  # spot rates rise late in the year
                            if month == AS_OF_MONTH:
                                actual *= AS_OF_SHARE
                        yield (year, month, div, dep, code, site, pack, account, ctype,
                               round(budget, 2), round(actual, 2), UPDATED_AT)


if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    with OUT.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow("year month division department site_code site_name package account cost_type budget actual updated_at".split())
        w.writerows(rows())
    print("wrote", OUT)
