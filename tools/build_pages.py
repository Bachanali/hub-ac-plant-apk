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
ROLE_PATCH = r"""
<script>
(function(){
  // Default to the least-privileged role until the server confirms otherwise.
  window.CURRENT_ROLE = 'Viewer';
  window.IS_ADMIN = false;
  window.canEdit = function(){ return false; };
  try { window._canEdit = false; } catch(e){}
  try { window._canWrite = false; } catch(e){}
  var adminHrefs = ['/tag_mapping','/email_reports','/usermanagement','/plants'];
  // Hide admin-only UI immediately (before the probe resolves).
  adminHrefs.forEach(function(h){ document.querySelectorAll('.nav a').forEach(function(a){
    if ((a.getAttribute('href')||'').split('?')[0] === h) a.style.display='none';
  });});
  ['arrangeBtn','deptArrangeBtn'].forEach(function(id){ var e=document.getElementById(id); if(e) e.style.display='none'; });
  document.querySelectorAll('.pb-admin').forEach(function(e){ e.style.display='none'; });
  var badge = document.querySelector('.badge-role'); if (badge) badge.textContent = 'Viewer';
  function applyRole(isAdmin){
    window.CURRENT_ROLE = isAdmin ? 'Admin' : 'Viewer';
    window.IS_ADMIN = isAdmin;
    window.canEdit = function(){ return isAdmin; };
    try { window._canEdit = isAdmin; } catch(e){}
    try { window._canWrite = isAdmin; } catch(e){}
    // hide/show admin-only nav links
    document.querySelectorAll('.nav a').forEach(function(a){
      var href = (a.getAttribute('href')||'').split('?')[0];
      if (adminHrefs.indexOf(href) >= 0) a.style.display = isAdmin ? '' : 'none';
    });
    // hide arrange / card-theme / admin panels for non-admins
    ['arrangeBtn','deptArrangeBtn'].forEach(function(id){
      var el = document.getElementById(id); if (el) el.style.display = isAdmin ? '' : 'none';
    });
    document.querySelectorAll('.pb-admin').forEach(function(e){ e.style.display = isAdmin ? '' : 'none'; });
    document.querySelectorAll('.pb-admin').forEach(function(e){ e.style.display = isAdmin ? '' : 'none'; });
    var badge = document.querySelector('.badge-role');
    if (badge) badge.textContent = isAdmin ? 'Admin' : 'Viewer';
  }
  fetch('/api/users', {credentials:'include'})
    .then(function(r){ return r.json(); })
    .then(function(data){
      // The proxy masks 403 as 200 {} for non-admins, so a real admin
      // response is a non-empty user array.
      applyRole(Array.isArray(data) && data.length >= 0 && !data._forbidden);
    }).catch(function(){ applyRole(false); });
})();
</script>
"""

HEADING_PATCH = r"""
<script>
(function(){
  var m = location.pathname.match(/(\d+)/); if (!m) return;
  var id = m[1];
  var isDev = location.pathname.indexOf('/device/') === 0;
  var endpoint = isDev ? '/api/devices' : '/api/departments';
  fetch(endpoint).then(function(r){ return r.json(); }).then(function(list){
    var it = (list||[]).filter(function(x){ return String(x.id) === String(id); })[0];
    if (!it) return;
    var name = it.name || ('#' + id);
    document.title = name + ' \u2014 VFD Monitoring';
    var h1 = document.querySelector('h1'); if (h1) h1.textContent = name;
    var plate = document.querySelector('.dop-plate'); if (plate) plate.textContent = name;
    if (isDev) {
      var dept = it.department || '';
      var enc = encodeURIComponent(dept);
      var back = document.querySelector('a.btn.btn-secondary');
      if (back) { back.href = '/vfd_monitor?department=' + enc; back.textContent = '\u2190 Back to ' + (dept || 'drives'); }
      var crumb = document.querySelector('.crumb');
      if (crumb) {
        var links = crumb.querySelectorAll('a');
        if (links.length >= 2) {
          links[1].href = '/vfd_monitor?department=' + enc;
          links[1].textContent = dept || 'drives';
        }
        // replace trailing "Device" text
        var nodes = crumb.childNodes;
        for (var i = nodes.length-1; i >= 0; i--) {
          if (nodes[i].nodeType === 3 && nodes[i].nodeValue.trim() === 'Device') {
            nodes[i].nodeValue = ' ' + name;
          }
        }
      }
      var chips = document.querySelectorAll('.np-conn-chip');
      if (chips.length >= 1 && it.conn_type) chips[0].textContent = it.conn_type;
      if (chips.length >= 2) chips[1].textContent = it.host || '';
      if (chips.length >= 3) chips[2].textContent = 'ID ' + (it.slave_id != null ? it.slave_id : '');
    } else {
      var crumb = document.querySelector('.crumb');
      if (crumb) {
        var nodes = crumb.childNodes;
        for (var i = nodes.length-1; i >= 0; i--) {
          if (nodes[i].nodeType === 3 && nodes[i].nodeValue.trim() === 'Department') {
            nodes[i].nodeValue = ' ' + name;
          }
        }
      }
    }
  }).catch(function(){});
})();
</script>
"""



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
        # Default rendered pages assume Admin; neutralise the baked role so a
        # Viewer never sees Admin UI before the runtime probe runs.
        html = html.replace('window.CURRENT_ROLE = "Admin";', 'window.CURRENT_ROLE = "Viewer";')
        html = html.replace('const _canEdit=true;', 'var _canEdit = true;')
        html = html.replace('const _canEdit=false;', 'var _canEdit = false;')
        html = html.replace('const IS_ADMIN = true;', 'const IS_ADMIN = false;')
        html = html.replace('window._canWrite = true;', 'window._canWrite = false;')
        if '</head>' in html:
            html = html.replace('</head>', ROLE_PATCH + '</head>', 1)
        (WEB / (route + ".html")).write_text(html, encoding="utf-8")
        print("rendered", route + ".html")

    # "/" is the department overview.
    shutil.copyfile(WEB / "dept_overview.html", WEB / "index.html")
    # ensure index.html also has role patch (already in dept_overview copy)


    shutil.copytree(SRC / "static", WEB / "static")

    appicon = BASE / "res" / "drawable" / "splash_logo.png"
    if appicon.is_file():
        shutil.copyfile(appicon, WEB / "appicon.png")

    print("web assets ready:", WEB)


if __name__ == "__main__":
    main()
