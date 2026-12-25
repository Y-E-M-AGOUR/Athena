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

DOMAIN = "example.org"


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
    assert check_workspace_profile(profile("Jane.Doe@Example.org"), DOMAIN) == (
        "jane.doe",
        "jane.doe@example.org",
    )


@pytest.mark.parametrize(
    "bad_profile",
    [
        # Personal Gmail with the same local part must not map to the staff user
        profile("jane@gmail.com", hd=None),
        # Another Workspace domain
        profile("jane@other.org", hd="other.org"),
        # Domain look-alikes
        profile("jane@example.org.evil.com", hd="example.org.evil.com"),
        profile("jane@notexample.org", hd="notexample.org"),
        # Email claims the domain but Google says it isn't a Workspace account there
        profile("jane@example.org", hd=None),
        # Unverified email
        profile("jane@example.org", verified=False),
        profile("jane@example.org", verified="true"),
        # Missing email
        {"email_verified": True, "hd": DOMAIN},
    ],
)
def test_rejects_accounts_outside_the_domain(bad_profile):
    with pytest.raises(AuthenticationError):
        check_workspace_profile(bad_profile, DOMAIN)


def test_allowed_domain_comes_from_env(monkeypatch):
    monkeypatch.setenv("ATHENA_ALLOWED_EMAIL_DOMAIN", " Other.ORG ")
    assert get_allowed_domain() == "other.org"


@pytest.mark.parametrize("unset", [None, "", "  "])
def test_nobody_signs_in_until_the_domain_is_set(monkeypatch, unset):
    if unset is None:
        monkeypatch.delenv("ATHENA_ALLOWED_EMAIL_DOMAIN", raising=False)
    else:
        monkeypatch.setenv("ATHENA_ALLOWED_EMAIL_DOMAIN", unset)
    with pytest.raises(AuthenticationError):
        get_allowed_domain()


def test_authorization_url_is_a_google_url_limited_to_the_domain(
    monkeypatch, google_config
):
    # The webapp sets window.location.href to this value, so it must be a
    # plain URL string (not a (url, state) tuple).
    monkeypatch.setenv("ATHENA_ALLOWED_EMAIL_DOMAIN", DOMAIN)
    url = oauth_authorization_url()
    assert isinstance(url, str)
    parsed = urlparse(url)
    assert parsed.netloc == "accounts.google.com"
    query = parse_qs(parsed.query)
    assert query["hd"] == [DOMAIN]
    assert query["redirect_uri"][0].endswith("/oauth2callback")


def test_signed_out_page_goes_to_google_but_static_file_does_not(
    monkeypatch, google_config
):
    monkeypatch.setenv("ATHENA_ALLOWED_EMAIL_DOMAIN", DOMAIN)
    app = Flask(__name__)
    app.secret_key = "test"

    with app.test_request_context("/static/favicon/athena.svg"):
        with pytest.raises(Unauthorized):
            login(request)

    with app.test_request_context("/demo/"):
        response = login(request)
        assert response.status_code == 302
        assert urlparse(response.location).netloc == "accounts.google.com"
