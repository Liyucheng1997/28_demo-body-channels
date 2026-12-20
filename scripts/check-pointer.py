"""Run against the Vite dev server with Python Playwright and local Chrome."""

from playwright.sync_api import sync_playwright
import sys

pw = sync_playwright().start()
b = pw.chromium.launch(
    channel="chrome", args=["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
)
for scale, width, height in [
    (1.5, 1280, 820),
    (1.25, 1183, 767),
    (2, 1024, 768),
    (1, 1440, 920),
]:
    p = b.new_page(
        viewport={"width": width, "height": height},
        device_scale_factor=scale,
        reduced_motion="reduce",
    )
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)
    p.goto(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173/")
    p.wait_for_selector("#loading.done", state="attached", timeout=40000)
    p.wait_for_timeout(280)

    def coords(key):
        return p.evaluate(
            """key=>{
    const {state,camera}=__atlas, c=document.querySelector('#overlay'),r=c.getBoundingClientRect(), main=document.querySelector('#scene').getBoundingClientRect();
    const dot=state.pointMeshes.find(d=>d.userData.pointKey===key);
    const v=dot.position.clone().project(camera);
    const x=(v.x+1)*main.width/2,y=(1-v.y)*main.height/2;
    const pixel=c.getContext('2d').getImageData(Math.floor(x*c.width/r.width), Math.floor(y*c.height/r.height),1,1).data;
    if(main.width!==r.width || main.height!==r.height || pixel[3]<100)throw Error(key+' misaligned');
    return [x,y]
  }""",
            key,
        )

    def test(key, click=False):
        x, y = coords(key)
        p.mouse.move(x, y)
        p.wait_for_function(
            "key=>document.querySelector('#tip:not(.hidden)')?.dataset.key===key",
            arg=key,
            timeout=5000,
        )
        if click:
            p.mouse.click(x, y)
            p.wait_for_function(
                "key=>__atlas.state.activePointKey===key.split(':').slice(0,2).join(':')",
                arg=key,
            )
            assert p.evaluate("__atlas.state.rightSide") == key.endswith(":R")
            p.wait_for_timeout(320)
            coords(key)
            p.click("#info-close")
            p.click("[data-view=home]")
            p.wait_for_timeout(400)

    test("EX:EX-HN3")
    test("LU:LU1:R")
    test("ST:ST36", True)
    if p.is_visible("#sidebar"):
        p.click("#sidebar-toggle")
    p.wait_for_timeout(350)
    test("PC:PC8:R", True)
    p.set_viewport_size(dict(width=width - 113, height=height - 55))
    p.click("[data-view=back]")
    p.wait_for_timeout(350)
    test("BL:BL23", True)
    print("PASS", scale, width, height, errors, flush=True)
    assert not errors
    p.close()
b.close()
pw.stop()
