"""Data for the 3D valley: real ground height, water surface, satellite photo and buildings around Richmond.
Then: blender --background --python pipeline/render.py -- 1920 40 anim 0 240 1
Then: the same command ending in "anim 0 1 1 labels"  # where the town names go in each frame
Then: python pipeline/scene.py film  # -> web/valley"""
import json, sys
import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as nd
from grid import *
T = Transformer.from_crs(4326, CRS, always_xy=True).transform; I = Transformer.from_crs(CRS, 4326, always_xy=True).transform
A = (-95.865, 29.505, -95.60, 29.665); D = ROOT / "data" / "raw" / "scene"; ST = 3  # 30 m grid

def main():
    x0, y0 = T(A[0], A[1]); x1, y1 = T(A[2], A[3]); c0, c1 = int((x0 - X0) // RES), int((x1 - X0) // RES); r0, r1 = int((Y1 - y1) // RES), int((Y1 - y0) // RES)
    c1 -= (c1 - c0) % ST; r1 -= (r1 - r0) % ST; s = np.s_[r0:r1, c0:c1]; t = np.load(RAW / "terrain.npz")
    ag = lambda a, f=np.mean: f(a.reshape(a.shape[0] // ST, ST, a.shape[1] // ST, ST), axis=(1, 3))
    z, reach, ref, hi = ag(t["z"][s]), ag(t["reach"][s], np.median), ag(t["ref"][s]), ag(t["hi"][s]); lev = ag(t["leveed"][s].astype("f4")) > .5; lo, s1 = t["lohi"]; chan = ag(t["chan"][s].astype("f4")) > .3
    h, w = z.shape; xs, ys = X0 + (c0 + (np.arange(w) + .5) * ST) * RES, Y1 - (r0 + (np.arange(h) + .5) * ST) * RES
    b = np.load(RAW / "buildings.npz"); bx, by = T(b["lon"], b["lat"]); i, j = (bx - xs[0]) / 30, (ys[0] - by) / 30; k = (i > 1) & (j > 1) & (i < w - 2) & (j < h - 2) & ~b["out"]
    C = Image.open(OUT / "color.jpg"); B = (-96.10, 29.34, -95.50, 29.80); gx, gy = np.meshgrid(np.linspace(xs[0], xs[-1], 2400), np.linspace(ys[0], ys[-1], int(2400 * h / w))); lo_, la = I(gx, gy); a = np.array(C).astype("f4")
    px, py = (lo_ - B[0]) / (B[2] - B[0]) * C.width - .5, (B[3] - la) / (B[3] - B[1]) * C.height - .5; tex = np.stack([nd.map_coordinates(a[..., q], [py, px], order=3) for q in range(3)], -1)
    Image.fromarray(tex.clip(0, 255).astype("u1")).save(D / "photo.png")
    towns = {"Richmond": (-95.7608, 29.5822), "Rosenberg": (-95.8086, 29.5572), "Sugar Land": (-95.6350, 29.6190), "Pecan Grove": (-95.7316, 29.6261), "Greatwood": (-95.6810, 29.5440)}
    tx, ty = np.array([T(*p) for p in towns.values()]).T
    np.savez(D / "scene.npz", names=np.array(list(towns)), ni=(tx - xs[0]) / 30, nj=(ys[0] - ty) / 30, z=z.astype("f4"), reach=reach.astype("f4"), ref=ref.astype("f4"), hi=hi.astype("f4"), lev=lev, chan=chan, lohi=t["lohi"], bi=i[k].astype("f4"), bj=j[k].astype("f4"), bp=b["pop"][k].astype("f4")); print(h, w, "buildings", int(k.sum()), "ground", np.percentile(z, [0, 1, 50, 99, 100]).round())
def film():
    """Animation frames -> web/valley/valley.mp4 (up, hold, back down), its poster and the town positions."""
    import shutil, subprocess
    V = ROOT / "web" / "valley"; V.mkdir(exist_ok=True); assert len(list((D / "anim").glob("*.png"))) == 240, "render all 240 frames first"
    flt = "[0:v]format=rgba,split=2[a][b];[b]drawbox=c=0x0e2230:t=fill:replace=1[bg];[bg][a]overlay,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,split=2[u][d];[u]tpad=stop_mode=clone:stop_duration=2[up];[d]reverse[dn];[up][dn]concat=n=2:v=1"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-i", str(D / "anim" / "%04d.png"), "-filter_complex", flt, "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-g", "15", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", str(V / "valley.mp4")], check=True)
    a = Image.open(D / "anim" / "0000.png").convert("RGBA"); p = Image.new("RGBA", a.size, (14, 34, 48, 255)); p.alpha_composite(a); p.convert("RGB").save(V / "poster.webp", quality=78, method=6); shutil.copy(D / "track.json", V / "track.json"); print({f.name: f.stat().st_size // 1024 for f in V.iterdir()}, "KB")
if __name__ == "__main__": film() if sys.argv[1:] == ["film"] else main()
