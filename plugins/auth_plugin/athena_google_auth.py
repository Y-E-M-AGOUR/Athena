"""Google sign-in limited to one Google Workspace domain (Athena).

Querybook's built-in ``app.auth.google_auth`` accepts any Google account and
turns the part of the email before the "@" into the username. That means
``jane@gmail.com`` and ``jane@example.org`` would both sign in as the same
user, "jane". This backend only lets in verified accounts from the allowed
Workspace domain.

Enable it with ``AUTH_BACKEND=auth_plugin.athena_google_auth`` and set the
domain with ``ATHENA_ALLOWED_EMAIL_DOMAIN``. Nobody can sign in until it is
set: there is no default, so a copy of Athena never lets in another
organization's accounts by accident.
"""

import os

from app.auth.google_auth import GoogleLoginManager
from app.auth.oauth_auth import OAUTH_CALLBACK_PATH
from app.auth.utils import AuthenticationError, abort_unauthorized


def get_allowed_domain() -> str:
    domain = (os.environ.get("ATHENA_ALLOWED_EMAIL_DOMAIN") or "").strip().lower()
    if not domain:
        raise AuthenticationError("ATHENA_ALLOWED_EMAIL_DOMAIN is not set")
    return domain


def check_workspace_profile(profile: dict, allowed_domain: str) -> tuple[str, str]:
    """Return (username, email) for an allowed profile, or raise AuthenticationError.

    ``profile`` is Google's OpenID Connect userinfo response. ``hd`` (hosted
    domain) is only present for Google Workspace accounts, and Google sets it
    itself, so a personal account can't fake it.
    """
    email = (profile.get("email") or "").strip().lower()
    hosted_domain = (profile.get("hd") or "").strip().lower()

    if profile.get("email_verified") is not True:
        raise AuthenticationError("Google account email is not verified")
    if hosted_domain != allowed_domain:
        raise AuthenticationError("Account is not in the allowed Workspace domain")
    if not email.endswith("@" + allowed_domain):
        raise AuthenticationError("Email is not in the allowed domain")

    return email.split("@")[0], email


class WorkspaceGoogleLoginManager(GoogleLoginManager):
    def _get_authn_url(self):
        # ``hd`` makes Google's account picker show only accounts in the domain.
        # It is a convenience for the person signing in, not a security check;
        # the check happens in _parse_user_profile.
        return self.oauth_session.authorization_url(
            self.oauth_config["authorization_url"], hd=get_allowed_domain()
        )

    def _parse_user_profile(self, resp):
        # A rejection raises AuthenticationError, which Querybook's OAuth
        # callback logs and turns into a 401.
        return check_workspace_profile(resp.json(), get_allowed_domain())


login_manager = WorkspaceGoogleLoginManager()

ignore_paths = [OAUTH_CALLBACK_PATH]


def init_app(app):
    login_manager.init_app(app)


def login(request):
    # Querybook sends every signed-out non-API request to Google and returns
    # there afterwards. A static file (e.g. the favicon the browser fetches on
    # its own) would become the page you land on after sign-in, so refuse it.
    if request.path.startswith("/static/"):
        abort_unauthorized()
    return login_manager.login(request)


def oauth_authorization_url():
    # When the page isn't served by Flask (the webpack dev server on :10001),
    # the webapp sends signed-out users to this URL. Without it the page stays
    # blank. Querybook reads it once at startup.
    url, _state = login_manager._get_authn_url()
    return url
