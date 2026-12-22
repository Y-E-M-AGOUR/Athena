import os

import yaml

from env import QuerybookSettings


def get_design_themes(
    plugin_dir: str = QuerybookSettings.QUERYBOOK_PLUGIN_PATH,
) -> list[str]:
    """Theme ids from the design files in the plugin folder's design_systems/.

    acme.yaml with a light and a dark section gives acme-light and acme-dark.
    The webapp's design-systems-loader.js reads the same files for their colors.
    """
    design_dir = os.path.join(plugin_dir, "design_systems")
    if not os.path.isdir(design_dir):
        return []

    themes = []
    for file_name in sorted(os.listdir(design_dir)):
        design_id, extension = os.path.splitext(file_name)
        if extension not in (".yaml", ".yml"):
            continue
        with open(os.path.join(design_dir, file_name)) as f:
            design = yaml.safe_load(f) or {}
        themes += [f"{design_id}-{m}" for m in ("light", "dark") if design.get(m)]
    return themes
