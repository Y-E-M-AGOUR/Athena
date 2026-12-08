import pytest

from app.auth.utils import AuthenticationError
from auth_plugin.pursuit_google_auth import check_workspace_profile, get_allowed_domain

DOMAIN = "pursuit.org"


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
