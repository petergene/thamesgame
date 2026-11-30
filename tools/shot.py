import asyncio, json, os, sys
from pathlib import Path
from playwright.async_api import async_playwright


def find_chrome():
    chrome_path = os.environ.get('CHROME_PATH')
    if chrome_path:
        return chrome_path
    for candidate in (
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome',
    ):
        if Path(candidate).is_file():
            return candidate
    return None


async def main():
    steps = json.loads(sys.argv[1]) if len(sys.argv) > 1 else []
    port = os.environ.get('PORT') or '8000'
    url = os.environ.get('URL') or f'http://127.0.0.1:{port}/index.html'
    launch_kwargs = {
        'args': [
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist',
        ],
    }
    chrome_path = find_chrome()
    if chrome_path:
        launch_kwargs['executable_path'] = chrome_path
    async with async_playwright() as p:
        b = await p.chromium.launch(**launch_kwargs)
        pg = await (
            b.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
            if os.environ.get('MOBILE')
            else b.new_page(viewport={'width': 1400, 'height': 860})
        )
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        await pg.goto(url)
        try:
            for st in steps:
                k = st[0]
                if k == 'wait': await pg.wait_for_timeout(st[1])
                elif k == 'gone': await pg.wait_for_selector(st[1], state='detached', timeout=240000)
                elif k == 'click': await pg.click(st[1])
                elif k == 'eval': r = await pg.evaluate(st[1]); logs.append(f'EVAL: {r}')
                elif k == 'shot': await pg.screenshot(path=st[1])
                elif k == 'key': await pg.keyboard.press(st[1])
                elif k == 'down': await pg.keyboard.down(st[1])
                elif k == 'up': await pg.keyboard.up(st[1])
        except Exception as e:
            logs.append("SCRIPT ERROR: " + str(e)[:300])
        for l in logs[-40:]:
            print(l)
        await b.close()


asyncio.run(main())
