from urllib.parse import parse_qs, urlparse

import pytest
from flask import Flask, request
from werkzeug.exceptions import Unauthorized

from app.auth.utils import AuthenticationError
from auth_plugin.athena_google_auth import (
    check_workspace_profile,
    get_allowed_domain,
    login,
    oauth_authorization_url,
)

DOMAIN = "pursuit.org"


@pytest.fixture
def google_config(monkeypatch):
    # Querybook downloads Google's OpenID config; keep the tests offline.
    monkeypatch.setattr(
        "app.auth.google_auth.get_google_oauth_config",
        lambda: {
            "authorization_endpoint": "https://accounts.google.com/o/oauth2/v2/auth",
            "token_endpoint": "https://oauth2.googleapis.com/token",
            "userinfo_endpoint": "https://openidconnect.googleapis.com/v1/userinfo",
        },
    )


def profile(email, hd=DOMAIN, verified=True):
    data = {"email": email, "email_verified": verified}
    if hd is not None:
        data["hd"] = hd
    return data


def test_allows_verified_workspace_account():
    assert check_workspace_profile(profile("Jane.Doe@Pursuit.org"), DOMAIN) == (
        "jane.doe",
        "jane.doe@pursuit.org",
    )


@pytest.mark.parametrize(
    "bad_profile",
    [
        # Personal Gmail with the same local part must not map to the staff user
        profile("jane@gmail.com", hd=None),
        # Another Workspace domain
        profile("jane@other.org", hd="other.org"),
        # Domain look-alikes
        profile("jane@pursuit.org.evil.com", hd="pursuit.org.evil.com"),
        profile("jane@notpursuit.org", hd="notpursuit.org"),
        # Email claims the domain but Google says it isn't a Workspace account there
        profile("jane@pursuit.org", hd=None),
        # Unverified email
        profile("jane@pursuit.org", verified=False),
        profile("jane@pursuit.org", verified="true"),
        # Missing email
        {"email_verified": True, "hd": DOMAIN},
    ],
)
def test_rejects_accounts_outside_the_domain(bad_profile):
    with pytest.raises(AuthenticationError):
        check_workspace_profile(bad_profile, DOMAIN)


def test_allowed_domain_comes_from_env(monkeypatch):
    monkeypatch.setenv("ATHENA_ALLOWED_EMAIL_DOMAIN", " Example.ORG ")
    assert get_allowed_domain() == "example.org"
    monkeypatch.delenv("ATHENA_ALLOWED_EMAIL_DOMAIN")
    assert get_allowed_domain() == DOMAIN


def test_authorization_url_is_a_google_url_limited_to_the_domain(
    monkeypatch, google_config
):
    # The webapp sets window.location.href to this value, so it must be a
    # plain URL string (not a (url, state) tuple).
    monkeypatch.delenv("ATHENA_ALLOWED_EMAIL_DOMAIN", raising=False)
    url = oauth_authorization_url()
    assert isinstance(url, str)
    parsed = urlparse(url)
    assert parsed.netloc == "accounts.google.com"
    query = parse_qs(parsed.query)
    assert query["hd"] == [DOMAIN]
    assert query["redirect_uri"][0].endswith("/oauth2callback")


def test_signed_out_page_goes_to_google_but_static_file_does_not(google_config):
    app = Flask(__name__)
    app.secret_key = "test"

    with app.test_request_context("/static/favicon/querybook.svg"):
        with pytest.raises(Unauthorized):
            login(request)

    with app.test_request_context("/demo_pursuit/"):
        response = login(request)
        assert response.status_code == 302
        assert urlparse(response.location).netloc == "accounts.google.com"
