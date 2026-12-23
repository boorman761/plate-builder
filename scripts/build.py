"""Builds everything into dist/.

  dist/web/     the Plate Builder web app (what goes on Netlify, and what the desktop app shows)
  dist/addon/   the Safari / Tampermonkey add-on, "Send to Plate Builder.user.js"
  dist/chrome/  the Chrome / Edge extension (load unpacked), which sends models to the desktop app
  dist/claude/  plate-builder.mcpb, the Claude connector for the desktop app (opened from Help → Add Plate Builder to Claude)

Usage: python scripts/build.py
"""
import os, shutil, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
read = lambda *a: open(P(*a), encoding='utf-8').read()

def build_addon():
    header = read('addon', 'src', 'header.txt')
    sites = read('addon', 'src', 'sites.js')
    bridge = read('addon', 'src', 'bridge.js')
    bridge = '\n'.join('  ' + l if l else l for l in bridge.split('\n'))
    return header + sites + bridge.rstrip() + '\n})();\n'

def build_web(addon):
    out = P('dist', 'web')
    shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    profiles = read('core', 'profiles.json').replace('</', '<\\/')
    html = read('web', 'app.html').replace('__PROFILES__', profiles).replace('__CORE__', '\n'.join([read('web', 'vendor', 'pako', 'pako_deflate.min.js'), read('core', 'zip.js'), read('core', 'core.js')]))
    open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(html)
    shutil.copy(P('web', 'slice-worker.js'), out)
    for lib in os.listdir(P('web', 'vendor')):
        for f in os.listdir(P('web', 'vendor', lib)):
            shutil.copy(P('web', 'vendor', lib, f), out)
    shutil.copy(P('core', 'text3d.js'), out)
    shutil.copy(P('web', 'scad.js'), out)
    shutil.copy(P('web', 'scad-worker.js'), out)
    shutil.copytree(P('web', 'openscad'), os.path.join(out, 'openscad'))
    shutil.copytree(P('web', 'fonts'), os.path.join(out, 'fonts'))
    open(os.path.join(out, 'plate-builder.user.js'), 'w', encoding='utf-8').write(addon)

if __name__ == '__main__':
    addon = build_addon()
    os.makedirs(P('dist', 'addon'), exist_ok=True)
    open(P('dist', 'addon', 'Send to Plate Builder.user.js'), 'w', encoding='utf-8').write(addon)
    build_web(addon)
    ch = P('dist', 'chrome')
    shutil.rmtree(ch, ignore_errors=True); shutil.copytree(P('chrome'), ch)
    open(os.path.join(ch, 'plate-builder.user.js'), 'w', encoding='utf-8').write(addon)
    shutil.copy(P('web', 'vendor', 'jszip', 'jszip.min.js'), ch)
    cl = P('dist', 'claude'); os.makedirs(cl, exist_ok=True)
    with zipfile.ZipFile(os.path.join(cl, 'plate-builder.mcpb'), 'w', zipfile.ZIP_DEFLATED) as z:
        for f in ('manifest.json', os.path.join('server', 'index.js')):
            z.write(P('claude', f), f.replace(os.sep, '/'))
    print('Built dist/web, dist/addon, dist/chrome and dist/claude')
