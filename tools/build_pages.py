#!/usr/bin/env python3
"""Render the bundled vfd-scada-monitor templates into offline HTML pages.

Source: https://github.com/Bachanali/vfd-scada-monitor (vendored in ./web).
The pages are rendered once at build time with inert stub data, then shipped in
APK assets. The WebView serves them locally; only /api/*, /login (POST) and
other actions go to the live server. So the UI still renders when the server is
down - it just has no data.
"""
import os
import re
import shutil
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

BASE = Path(__file__).resolve().parent.parent
WEB = BASE / "web"
ASSETS = BASE / "assets"
PAGES = ASSETS / "pages"
STATIC = ASSETS / "static"

# URL routes that map 1:1 to a template file name.
ROUTES = {
    "dept_overview": "dept_overview.html",
    "dashboard": "dashboard.html",
    "login": "login.html",
    "alarms": "alarms.html",
    "devices": "devices.html",
    "departments": "departments.html",
    "dept_detail": "dept_detail.html",
    "device_detail": "device_detail.html",
    "datalogging": "datalogging.html",
    "reports": "reports.html",
    "email_reports": "email_reports.html",
    "tag_mapping": "tag_mapping.html",
    "plants": "plants.html",
    "usermanagement": "usermanagement.html",
    "vfd_monitor": "vfd_monitor.html",
}

# "/" is the department overview page.
EXTRA_ROUTES = {
    "index": "dept_overview.html",
}


class Stub:
    """Inert object: every attribute returns a harmless placeholder."""
    def __init__(self, **kw):
        self.__dict__.update(kw)

    def __getattr__(self, name):
        return ""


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
    if PAGES.exists():
        shutil.rmtree(PAGES)
    PAGES.mkdir(parents=True, exist_ok=True)
    if STATIC.exists():
        shutil.rmtree(STATIC)
    shutil.copytree(WEB / "static", STATIC)

    env = Environment(
        loader=FileSystemLoader(str(WEB / "templates")),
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

    for route, template in {**ROUTES, **EXTRA_ROUTES}.items():
        ctx = dict(common)
        ctx["page"] = route
        html = env.get_template(template).render(**ctx)
        # The heartbeat redirects to /logout from a local page; the native app
        # handles session clearing itself. Neutralise it so an offline launch
        # never turns into a failed network navigation / browser error page.
        html = html.replace("window.location.replace('/logout');", "/* offline-safe */;")
        (PAGES / (route + ".html")).write_text(html, encoding="utf-8")
        print(f"  {route}.html <- {template}")

    print(f"Assets: {len(list(PAGES.glob('*.html')))} pages, "
          f"{sum(1 for _ in STATIC.rglob('*') if _.is_file())} static files")


if __name__ == "__main__":
    main()
