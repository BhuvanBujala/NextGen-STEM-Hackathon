"""Shared grid: the Brazos through Fort Bend County, Simonton to Thompsons. UTM 15N, 10 m working cells."""
from pathlib import Path
from pyproj import Transformer
from rasterio.transform import from_origin

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "wide"
OUT = ROOT / "web" / "data"
CRS = "EPSG:32615"
WEST, SOUTH, EAST, NORTH = -96.10, 29.34, -95.50, 29.80  # lon/lat study area
RES = 10
AGG = 3  # 10 m -> 30 m for scoring, AI and display

_t = Transformer.from_crs(4326, CRS, always_xy=True)
_x, _y = zip(*[_t.transform(a, b) for a in (WEST, EAST) for b in (SOUTH, NORTH)])
_S = RES * AGG
X0 = int(min(_x) // _S * _S)
Y1 = int(-(-max(_y) // _S) * _S)
W = int((max(_x) - X0) // _S) * AGG
H = int((Y1 - min(_y)) // _S) * AGG
X1, Y0 = X0 + W * RES, Y1 - H * RES
TRANSFORM = from_origin(X0, Y1, RES, RES)

FT = 0.3048
GAUGE = "08114000"
GAUGE_LONLAT = (-95.7577275, 29.5824589)
GAUGE_ZERO_FT = 26.73  # NAVD88 elevation of stage 0, from NWS gauge metadata (RMOT2)

# Sentinel-1 passes with the river stage (ft) USGS recorded at the time.
FLOODS = {
    "20150531": ("2015", 49.51), "20160419": ("2016", 42.79), "20160606": ("2016", 50.66),
    "20170829": ("2017", 49.72), "20170830": ("2017", 53.35), "20170905": ("2017", 42.82),
    "20190510": ("2019", 47.99), "20190515": ("2019", 43.51),
    "20240507": ("2024", 41.31), "20240512": ("2024", 45.90),
    "20240519": ("2024", 43.74), "20240524": ("2024", 44.13),
}
DRY = ["20170812", "20170818", "20170824", "20180328", "20180409", "20240425",
       "20160412", "20180414", "20210516", "20240430"]
ASC = {"20170829", "20190515", "20240512", "20240524", "20160412", "20180414", "20210516", "20240430"}
