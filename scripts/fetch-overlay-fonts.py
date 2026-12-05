"""Download SIL OFL fonts that cover Vietnamese and keep a bold static subset.

Output: renderer/public/fonts/*.ttf plus OFL.txt.
"""

from __future__ import annotations

import io
import urllib.parse
import urllib.request
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.subset import Options, Subsetter
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "renderer" / "public" / "fonts"
BASE = "https://cdn.jsdelivr.net/gh/google/fonts@main/"
UNICODES = [code for start, end in (
    (0x0000, 0x00FF),
    (0x0100, 0x024F),
    (0x02C6, 0x02C6),
    (0x02DC, 0x02DC),
    (0x0300, 0x036F),
    (0x1E00, 0x1EFF),
    (0x2000, 0x206F),
    (0x20AB, 0x20AB),
    (0x2122, 0x2122),
) for code in range(start, end + 1)]
REQUIRED = (0x0111, 0x01A1, 0x1EDD)  # đ ơ ờ

# (output name, repo path, axis pin or None)
FONTS: list[tuple[str, str, dict[str, float] | None]] = [
    ("BeVietnamPro-Bold.ttf", "ofl/bevietnampro/BeVietnamPro-Bold.ttf", None),
    ("Barlow-Bold.ttf", "ofl/barlow/Barlow-Bold.ttf", None),
    ("FiraSans-Bold.ttf", "ofl/firasans/FiraSans-Bold.ttf", None),
    ("Spectral-Bold.ttf", "ofl/spectral/Spectral-Bold.ttf", None),
    ("Rowdies-Bold.ttf", "ofl/rowdies/Rowdies-Bold.ttf", None),
    ("ChakraPetch-Bold.ttf", "ofl/chakrapetch/ChakraPetch-Bold.ttf", None),
    ("Prompt-Bold.ttf", "ofl/prompt/Prompt-Bold.ttf", None),
    ("Sarabun-Bold.ttf", "ofl/sarabun/Sarabun-Bold.ttf", None),
    ("Pacifico-Regular.ttf", "ofl/pacifico/Pacifico-Regular.ttf", None),
    ("PatrickHand-Regular.ttf", "ofl/patrickhand/PatrickHand-Regular.ttf", None),
    ("PaytoneOne-Regular.ttf", "ofl/paytoneone/PaytoneOne-Regular.ttf", None),
    ("Itim-Regular.ttf", "ofl/itim/Itim-Regular.ttf", None),
    ("Inter-Bold.ttf", "ofl/inter/Inter[opsz,wght].ttf", {"wght": 700}),
    ("Nunito-Bold.ttf", "ofl/nunito/Nunito[wght].ttf", {"wght": 700}),
    ("Montserrat-Bold.ttf", "ofl/montserrat/Montserrat[wght].ttf", {"wght": 700}),
    ("OpenSans-Bold.ttf", "ofl/opensans/OpenSans[wdth,wght].ttf", {"wght": 700}),
    ("NotoSans-Bold.ttf", "ofl/notosans/NotoSans[wdth,wght].ttf", {"wght": 700}),
    ("NotoSerif-Bold.ttf", "ofl/notoserif/NotoSerif[wdth,wght].ttf", {"wght": 700}),
    ("Quicksand-Bold.ttf", "ofl/quicksand/Quicksand[wght].ttf", {"wght": 700}),
    ("Comfortaa-Bold.ttf", "ofl/comfortaa/Comfortaa[wght].ttf", {"wght": 700}),
    ("Lexend-Bold.ttf", "ofl/lexend/Lexend[wght].ttf", {"wght": 700}),
    ("Manrope-Bold.ttf", "ofl/manrope/Manrope[wght].ttf", {"wght": 700}),
    ("Mulish-Bold.ttf", "ofl/mulish/Mulish[wght].ttf", {"wght": 700}),
    ("IBMPlexSans-Bold.ttf", "ofl/ibmplexsans/IBMPlexSans[wdth,wght].ttf", {"wght": 700}),
    ("Exo2-Bold.ttf", "ofl/exo2/Exo2[wght].ttf", {"wght": 700}),
    ("JosefinSans-Bold.ttf", "ofl/josefinsans/JosefinSans[wght].ttf", {"wght": 700}),
    ("Oswald-Bold.ttf", "ofl/oswald/Oswald[wght].ttf", {"wght": 700}),
    ("Raleway-Bold.ttf", "ofl/raleway/Raleway[wght].ttf", {"wght": 700}),
    ("Baloo2-Bold.ttf", "ofl/baloo2/Baloo2[wght].ttf", {"wght": 700}),
    ("DancingScript-Bold.ttf", "ofl/dancingscript/DancingScript[wght].ttf", {"wght": 700}),
    ("PlayfairDisplay-Bold.ttf", "ofl/playfairdisplay/PlayfairDisplay[wght].ttf", {"wght": 700}),
    ("Merriweather-Bold.ttf", "ofl/merriweather/Merriweather[opsz,wdth,wght].ttf", {"wght": 700}),
    ("Lora-Bold.ttf", "ofl/lora/Lora[wght].ttf", {"wght": 700}),
    ("Bitter-Bold.ttf", "ofl/bitter/Bitter[wght].ttf", {"wght": 700}),
    ("CrimsonPro-Bold.ttf", "ofl/crimsonpro/CrimsonPro[wght].ttf", {"wght": 700}),
    ("SourceSans3-Bold.ttf", "ofl/sourcesans3/SourceSans3[wght].ttf", {"wght": 700}),
]

ROBOTO_URLS = [
    "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Bold.ttf",
    "https://cdn.jsdelivr.net/gh/google/fonts@main/apache/roboto/static/Roboto-Bold.ttf",
    "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/Roboto-Bold.ttf",
]


def download(url: str, destination: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": "xamxixiu-fonts"})
    with urllib.request.urlopen(request, timeout=120) as response:
        destination.write_bytes(response.read())


def subset(font: TTFont) -> TTFont:
    options = Options()
    options.layout_features = []
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.recommended_glyphs = True
    options.ignore_missing_unicodes = True
    options.hinting = False
    tool = Subsetter(options=options)
    tool.populate(unicodes=UNICODES)
    tool.subset(font)
    buffer = io.BytesIO()
    font.save(buffer)
    buffer.seek(0)
    return TTFont(buffer)


def has_vietnamese(font: TTFont) -> bool:
    cmap = font.getBestCmap() or {}
    return all(code in cmap for code in REQUIRED)


def prepare(source: Path, axes: dict[str, float] | None, destination: Path) -> None:
    font = TTFont(source)
    if axes:
        instantiateVariableFont(font, axes, inplace=True)
        buffer = io.BytesIO()
        font.save(buffer)
        buffer.seek(0)
        font = TTFont(buffer)
    if not has_vietnamese(font):
        raise RuntimeError("missing Vietnamese glyphs")
    subset(font).save(destination)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    download(BASE + "ofl/bevietnampro/OFL.txt", OUT / "OFL.txt")
    failures: list[str] = []

    roboto = OUT / "_Roboto-Bold.src.ttf"
    roboto_out = OUT / "Roboto-Bold.ttf"
    roboto_ok = roboto_out.exists() and roboto_out.stat().st_size > 1000
    if roboto_ok:
        print("skip Roboto-Bold.ttf")
    for url in ([] if roboto_ok else ROBOTO_URLS):
        try:
            download(url, roboto)
            prepare(roboto, None, OUT / "Roboto-Bold.ttf")
            roboto_ok = True
            print(f"ok Roboto-Bold.ttf { (OUT / 'Roboto-Bold.ttf').stat().st_size }")
            break
        except Exception as error:
            print(f"roboto miss {url} {error}")
    roboto.unlink(missing_ok=True)
    if not roboto_ok:
        failures.append("Roboto-Bold.ttf")

    for name, repo_path, axes in FONTS:
        encoded = urllib.parse.quote(repo_path)
        temporary = OUT / f"_{name}.src.ttf"
        destination = OUT / name
        if destination.exists() and destination.stat().st_size > 1000:
            print(f"skip {name}")
            continue
        try:
            download(BASE + encoded, temporary)
            prepare(temporary, axes, OUT / name)
            print(f"ok {name} {(OUT / name).stat().st_size}")
        except Exception as error:
            failures.append(f"{name}: {error}")
            print(f"FAIL {name} {error}")
        finally:
            temporary.unlink(missing_ok=True)

    if failures:
        raise SystemExit("failed:\n" + "\n".join(failures))


if __name__ == "__main__":
    main()
