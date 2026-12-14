"""Apexa dual-listener server entrypoint (LAN HTTPS/WSS + localhost HTTP)."""

from __future__ import annotations

import argparse
import asyncio
from pathlib import Path
from typing import Iterable
import webbrowser

from aiohttp import web

from .gamepad import VirtualGamepad
from .net import detect_lan_interfaces
from .tls import create_ssl_context
from .ws_handler import SessionManager

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_WEB_DIST_DIR = ROOT_DIR / "web" / "dist"


class ApexaServer:
    """Runs the controller HTTPS/WSS listener and localhost-only dashboard listener."""

    def __init__(
        self,
        lan_port: int = 8443,
        dashboard_port: int = 8080,
        cert_dir: Path | None = None,
        web_dist_dir: Path | None = None,
        gamepad: VirtualGamepad | None = None,
        layout_path: Path | None = None,
    ) -> None:
        self._requested_lan_port = lan_port
        self._requested_dashboard_port = dashboard_port
        self.lan_port = lan_port
        self.dashboard_port = dashboard_port
        self.cert_dir = cert_dir
        self.web_dist_dir = web_dist_dir or DEFAULT_WEB_DIST_DIR

        self.interfaces = detect_lan_interfaces()
        self.session_manager = SessionManager(
            interfaces=self.interfaces,
            lan_port=lan_port,
            gamepad=gamepad,
            layout_path=layout_path,
        )

        self._controller_runner: web.AppRunner | None = None
        self._dashboard_runner: web.AppRunner | None = None
        self._controller_site: web.TCPSite | None = None
        self._dashboard_site: web.TCPSite | None = None
        self._watchdog_task: asyncio.Task[None] | None = None

    def _dist_file(self, *parts: str) -> Path:
        return self.web_dist_dir.joinpath(*parts)

    async def _serve_controller_html(self, request: web.Request) -> web.StreamResponse:
        target = self._dist_file("controller", "index.html")
        if not target.is_file():
            return web.Response(
                status=503,
                text="Apexa frontend build missing. Run `npm run build` in web/.",
            )
        return web.FileResponse(target)

    async def _serve_dashboard_html(self, request: web.Request) -> web.StreamResponse:
        target = self._dist_file("dashboard", "index.html")
        if not target.is_file():
            return web.Response(
                status=503,
                text="Apexa frontend build missing. Run `npm run build` in web/.",
            )
        return web.FileResponse(target)

    def _add_public_icon_routes(self, app: web.Application) -> None:
        public_files = (
            "favicon.ico",
            "favicon.svg",
            "favicon-16.png",
            "favicon-32.png",
            "favicon-48.png",
            "apple-touch-icon.png",
            "icon-192.png",
            "icon-512.png",
            "maskable-512.png",
            "site.webmanifest",
        )
        for filename in public_files:
            file_path = self._dist_file(filename)

            async def _serve_static(
                request: web.Request, path: Path = file_path
            ) -> web.StreamResponse:
                if not path.is_file():
                    raise web.HTTPNotFound()
                return web.FileResponse(path)

            app.router.add_get(f"/{filename}", _serve_static)

    async def _api_state(self, request: web.Request) -> web.Response:
        return web.json_response(self.session_manager.get_dashboard_snapshot())

    async def _api_select_network(self, request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "Invalid JSON body"}, status=400)
        ip = str(body.get("ip", "")).strip()
        if not ip:
            return web.json_response({"error": "Missing ip"}, status=400)
        ok = await self.session_manager.set_selected_ip(ip)
        if not ok:
            return web.json_response({"error": "Unknown interface IP"}, status=400)
        return web.json_response(self.session_manager.get_dashboard_snapshot())

    async def _api_regenerate_token(self, request: web.Request) -> web.Response:
        await self.session_manager.regenerate_token()
        return web.json_response(self.session_manager.get_dashboard_snapshot())

    async def _api_update_config(self, request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "Invalid JSON body"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"error": "Config must be an object"}, status=400)
        await self.session_manager.update_config(body)
        return web.json_response(self.session_manager.get_dashboard_snapshot())

    async def _api_update_layout(self, request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "Invalid JSON body"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"error": "Layout must be an object"}, status=400)
        await self.session_manager.update_layout(body)
        return web.json_response(self.session_manager.get_dashboard_snapshot())

    def _build_controller_app(self) -> web.Application:
        app = web.Application()
        app.router.add_get("/c", self._serve_controller_html)
        app.router.add_get("/ws/controller", self.session_manager.handle_controller_ws)
        self._add_public_icon_routes(app)
        assets_dir = self._dist_file("assets")
        if assets_dir.is_dir():
            app.router.add_static("/assets", assets_dir)
        return app

    def _build_dashboard_app(self) -> web.Application:
        app = web.Application()
        app.router.add_get("/", self._serve_dashboard_html)
        app.router.add_get("/api/state", self._api_state)
        app.router.add_post("/api/network", self._api_select_network)
        app.router.add_post("/api/token/regenerate", self._api_regenerate_token)
        app.router.add_post("/api/config", self._api_update_config)
        app.router.add_post("/api/layout", self._api_update_layout)
        app.router.add_get("/ws/dashboard", self.session_manager.handle_dashboard_ws)
        self._add_public_icon_routes(app)
        assets_dir = self._dist_file("assets")
        if assets_dir.is_dir():
            app.router.add_static("/assets", assets_dir)
        return app

    @staticmethod
    def _extract_bound_port(site: web.TCPSite) -> int:
        server = getattr(site, "_server", None)
        if server is None or not getattr(server, "sockets", None):
            raise RuntimeError("Site failed to bind socket")
        return int(server.sockets[0].getsockname()[1])

    async def start(self) -> None:
        """Start both HTTPS controller and localhost HTTP dashboard listeners."""
        lan_ips: Iterable[str] = [iface.ip for iface in self.interfaces]
        ssl_ctx = create_ssl_context(lan_ips=lan_ips, cert_dir=self.cert_dir)

        controller_app = self._build_controller_app()
        dashboard_app = self._build_dashboard_app()

        self._controller_runner = web.AppRunner(controller_app, access_log=None)
        self._dashboard_runner = web.AppRunner(dashboard_app, access_log=None)
        await self._controller_runner.setup()
        await self._dashboard_runner.setup()

        self._controller_site = web.TCPSite(
            self._controller_runner,
            host="0.0.0.0",
            port=self._requested_lan_port,
            ssl_context=ssl_ctx,
        )
        self._dashboard_site = web.TCPSite(
            self._dashboard_runner,
            host="127.0.0.1",
            port=self._requested_dashboard_port,
        )

        await self._controller_site.start()
        await self._dashboard_site.start()

        self.lan_port = self._extract_bound_port(self._controller_site)
        self.dashboard_port = self._extract_bound_port(self._dashboard_site)
        self.session_manager.set_lan_port(self.lan_port)
        if self._watchdog_task is None:
            self._watchdog_task = asyncio.create_task(
                self.session_manager.run_failsafe_watchdog()
            )

    async def stop(self) -> None:
        """Gracefully close sessions and stop both HTTP/HTTPS servers."""
        if self._watchdog_task is not None:
            self._watchdog_task.cancel()
            try:
                await self._watchdog_task
            except asyncio.CancelledError:
                pass
            self._watchdog_task = None
        await self.session_manager.close_all()
        if self._controller_runner is not None:
            await self._controller_runner.cleanup()
            self._controller_runner = None
        if self._dashboard_runner is not None:
            await self._dashboard_runner.cleanup()
            self._dashboard_runner = None


async def _run_cli(args: argparse.Namespace) -> None:
    server = ApexaServer(
        lan_port=args.lan_port,
        dashboard_port=args.dashboard_port,
    )
    await server.start()
    dash_url = f"http://127.0.0.1:{server.dashboard_port}"
    connect_url = server.session_manager.get_connect_url()
    print(f"Apexa dashboard:  {dash_url}")
    print(f"Apexa controller: {connect_url}")

    if not args.no_browser:
        webbrowser.open(dash_url)

    stop_event = asyncio.Event()
    try:
        await stop_event.wait()
    except (asyncio.CancelledError, KeyboardInterrupt):
        pass
    finally:
        await server.stop()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Apexa virtual wheel server")
    parser.add_argument("--lan-port", type=int, default=8443)
    parser.add_argument("--dashboard-port", type=int, default=8080)
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not open the PC dashboard automatically",
    )
    args = parser.parse_args(argv)
    try:
        asyncio.run(_run_cli(args))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
