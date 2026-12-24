import os
import shutil
import tkinter as tk
from unittest import mock

import pytest
import yaml

import CLI
import GUI

EXAMPLE_DIR = os.path.join(os.path.dirname(__file__), "example", "riseholme")
RISEHOLME_TMAP = os.path.join(EXAMPLE_DIR, "riseholme.tmap")
RISEHOLME_YAML = os.path.join(EXAMPLE_DIR, "riseholme.yaml")
RISEHOLME_PGM = os.path.join(EXAMPLE_DIR, "riseholme.pgm")


def test_cli_reads_riseholme_example():
    names = CLI.nodeNames(RISEHOLME_TMAP)
    coords = CLI.nodeCoords(RISEHOLME_TMAP)
    paths = CLI.pathNums(RISEHOLME_TMAP)

    assert len(names) == 133
    assert len(coords) == 133
    assert len(paths) == 215
    assert CLI.nodeNumber(RISEHOLME_TMAP) == 142
    assert [["WayPoint66"], ["WayPoint58"]] in paths


def test_cli_add_edit_path_delete_roundtrip(tmp_path):
    tmap_copy = tmp_path / "map.tmap"
    shutil.copy(RISEHOLME_TMAP, tmap_copy)

    with mock.patch("builtins.input", side_effect=["12.5", "34.25"]):
        CLI.addNode(str(tmap_copy))
    assert "WayPoint142" in CLI.nodeNames(str(tmap_copy))

    with mock.patch("builtins.input", side_effect=["WayPoint142", "55.5", "66.5"]):
        CLI.editNode(str(tmap_copy))
    coords = {c[2]: (c[0], c[1]) for c in CLI.nodeCoords(str(tmap_copy))}
    assert coords["WayPoint142"] == (55.5, 66.5)

    with mock.patch("builtins.input", side_effect=["WayPoint142", "WayPoint1"]):
        CLI.addPath(str(tmap_copy))
    data = CLI.readYaml(str(tmap_copy))
    added = next(n for n in data if n["meta"]["node"] == "WayPoint142")
    assert added["node"]["edges"]
    assert added["node"]["edges"][0]["edge_id"] == "WayPoint142_WayPoint1"
    assert added["node"]["edges"][0]["node"] == "WayPoint1"

    with mock.patch("builtins.input", side_effect=["WayPoint142", "WayPoint1"]):
        CLI.deletePath(str(tmap_copy))
    assert [["WayPoint142"], ["WayPoint1"]] not in CLI.pathNums(str(tmap_copy))

    with mock.patch("builtins.input", side_effect=["WayPoint1"]):
        CLI.deleteNode(str(tmap_copy))
    assert "WayPoint1" not in CLI.nodeNames(str(tmap_copy))
    assert all(p[1][0] != "WayPoint1" for p in CLI.pathNums(str(tmap_copy)))


def test_gui_loads_riseholme_and_preserves_scale_method():
    try:
        app = GUI.GUI()
    except tk.TclError as exc:
        pytest.skip(f"No display available for GUI test: {exc}")

    try:
        app.withdraw()
        app.yamlPath = RISEHOLME_YAML
        app.tmapPath = RISEHOLME_TMAP
        app.mapPath = RISEHOLME_PGM
        app.show_frame("Edit")
        app.update_idletasks()

        edit = app.frames["Edit"]
        assert len(edit.canvas.find_all()) == 482
        assert callable(edit.scale)
        assert edit.resolution == 0.05

        edit.resolution = 0.025
        edit.SCALE = 2.0
        event = type("Event", (), {"x": 100, "y": 200})()
        edit.type = 3
        edit.getxy(event)
        cx = ((edit.pathx1 - edit.ORIGIN[0]) / edit.resolution) / edit.SCALE
        cy = (edit.height / edit.SCALE) - (((edit.pathy1 - edit.ORIGIN[1]) / edit.resolution) / edit.SCALE)
        assert cx == pytest.approx(100.0)
        assert cy == pytest.approx(200.0)
    finally:
        app.destroy()


def test_release_workflow_yaml_valid():
    workflow_path = os.path.join(os.path.dirname(__file__), ".github", "workflows", "release.yml")
    with open(workflow_path, encoding="utf-8") as f:
        data = yaml.safe_load(f)
    matrix_os = [item["os"] for item in data["jobs"]["build"]["strategy"]["matrix"]["include"]]
    assert set(matrix_os) == {"macos-latest", "windows-latest", "ubuntu-latest"}
