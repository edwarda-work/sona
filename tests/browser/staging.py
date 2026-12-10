"""Stage src/ in a temp folder so a plain http:// page can load Sona's MAIN-world scripts."""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = 'content/main/audio-runtime.js'
EXTENSION_CHECK = 'EXTENSION_ROOT.test(baseUrl)'


def stage_sources(temp: Path) -> None:
    shutil.copytree(ROOT / 'src', temp, dirs_exist_ok=True)
    runtime = temp / RUNTIME
    source = runtime.read_text()
    assert source.count(EXTENSION_CHECK) == 1, 'audio-runtime.js extension check changed'
    # The test page is served from localhost rather than chrome-extension://.
    runtime.write_text(source.replace(EXTENSION_CHECK, "baseUrl === location.origin + '/'"))

