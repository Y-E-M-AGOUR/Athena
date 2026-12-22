from lib.design_systems import get_design_themes


def test_themes_come_from_the_files(tmp_path):
    folder = tmp_path / "design_systems"
    folder.mkdir()
    (folder / "acme.yaml").write_text("light: {text: '#000000'}\ndark: {text: '#fff'}")
    (folder / "beta.yml").write_text("dark: {text: '#ffffff'}")
    (folder / "README.md").write_text("light: not a design")

    assert get_design_themes(str(tmp_path)) == ["acme-light", "acme-dark", "beta-dark"]


def test_no_folder(tmp_path):
    assert get_design_themes(str(tmp_path)) == []
