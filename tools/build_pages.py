#!/usr/bin/env python3
"""Render the vendored vfd-scada-monitor web app into APK assets (Hub Solar pattern).

Source: https://github.com/Bachanali/vfd-scada-monitor (vendored in ./web_src).
Output: ./web - the asset root used with `aapt2 link -A web`.

LocalServer serves these pages from the APK; only data/actions are proxied to
the live API, so the whole UI renders even when the server is down.
"""
import shutil
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

BASE = Path(__file__).resolve().parent.parent
SRC = BASE / "web_src"
WEB = BASE / "web"

ROUTES = [
    "login", "dept_overview", "dashboard", "departments", "alarms",
    "vfd_monitor", "devices", "tag_mapping", "datalogging", "reports",
    "email_reports", "plants", "usermanagement", "dept_detail", "device_detail",
]


class Stub:
    """Inert object: every attribute returns a harmless placeholder."""

    def __init__(self, **kw):
        self.__dict__.update(kw)

    def __getattr__(self, name):
        return ""



# Fill the server-rendered name/title of a detail page from the list API.
HEADING_PATCH = """<script>
(function(){
  var m = location.pathname.match(/(\\d+)/); if (!m) return;
  var isDev = location.pathname.indexOf('/device/') === 0;
  fetch(isDev ? '/api/devices' : '/api/departments')
    .then(function(r){ return r.json(); })
    .then(function(list){
      var it = (list||[]).filter(function(x){ return String(x.id) === m[1]; })[0];
      if (!it) return;
      var name = it.name || ('#' + m[1]);
      document.title = name + ' \u2014 VFD Monitoring';
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        if (n.nodeValue === 'Device') n.nodeValue = name;
        else if (n.nodeValue === 'Department') n.nodeValue = name;
      }
    }).catch(function(){});
})();
</script>"""

def url_for(endpoint, **kwargs):
    if endpoint == "static":
        return "/static/" + str(kwargs.get("filename", "")).lstrip("/")
    if endpoint == "home":
        return "/"
    if endpoint == "login":
        return "/login"
    if endpoint == "logout":
        return "/logout"
    if endpoint == "dashboard":
        return "/dashboard"
    if endpoint.startswith("page_"):
        slug = endpoint[5:]
        return "/" if slug == "dept_overview" else "/" + slug
    return "/" + endpoint


def asset_v(path):
    return "1"


def main():
    if WEB.exists():
        shutil.rmtree(WEB)
    WEB.mkdir(parents=True, exist_ok=True)

    env = Environment(
        loader=FileSystemLoader(str(SRC / "templates")),
        undefined=StrictUndefined,
        autoescape=False,
    )

    user = Stub(role="Admin", username="", can_write=True, id=0, name="")
    common = {
        "page": "",
        "user": user,
        "current_user": user,
        "current_year": 2026,
        "app_tag": "vfd5112",
        "asset_v": asset_v,
        "url_for": url_for,
        "dept": Stub(name="Department"),
        "device": Stub(
            name="Device",
            department="Department",
            location="",
            conn_type="TCP",
            host="",
            slave_id=1,
        ),
        "dept_id": 1,
        "device_id": 1,
        "label": "",
    }

    # Detail pages are one local file for every id (/device/12, /dept/3, ...):
    # take the id from the URL at runtime instead of baking in a stub.
    id_expr = "parseInt((location.pathname.match(/(\\d+)/)||[])[1]||'1',10)"

    for route in ROUTES:
        ctx = dict(common)
        ctx["page"] = route
        if route == "device_detail":
            ctx["device_id"] = id_expr
        if route == "dept_detail":
            ctx["dept_id"] = id_expr
        html = env.get_template(route + ".html").render(**ctx)
        if route in ("device_detail", "dept_detail"):
            html = html.replace("</body>", HEADING_PATCH + "</body>")
        # Local pages handle the session natively; never navigate to /logout
        # over the network (that would show a browser error when offline).
        html = html.replace("window.location.replace('/logout');", "/* offline-safe */;")
        (WEB / (route + ".html")).write_text(html, encoding="utf-8")
        print("rendered", route + ".html")

    # "/" is the department overview.
    shutil.copyfile(WEB / "dept_overview.html", WEB / "index.html")

    shutil.copytree(SRC / "static", WEB / "static")

    appicon = BASE / "res" / "drawable" / "splash_logo.png"
    if appicon.is_file():
        shutil.copyfile(appicon, WEB / "appicon.png")

    print("web assets ready:", WEB)


if __name__ == "__main__":
    main()
