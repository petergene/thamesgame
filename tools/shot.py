import asyncio, sys, json
from playwright.async_api import async_playwright
async def main():
    steps = json.loads(sys.argv[1]) if len(sys.argv) > 1 else []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        import os
        pg = await (b.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, device_scale_factor=2) if os.environ.get('MOBILE') else b.new_page(viewport={'width':1400,'height':860}))
        logs=[]
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        await pg.goto('http://127.0.0.1:8765/index.html')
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
          logs.append("SCRIPT ERROR: "+str(e)[:300])
        for l in logs[-40:]: print(l)
        await b.close()
asyncio.run(main())
