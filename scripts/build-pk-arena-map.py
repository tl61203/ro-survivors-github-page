"""Import the client's PvP arena (pvp_2vs2) for the PK arena MOD. No monsters.

python3 scripts/build-pk-arena-map.py --source /path/to/RAGNAROK_261002-assets
Requires Pillow and numpy at build time only.
"""
from build_native_stage import import_native_stage
from build_pyramid_assets import MapCrop


# North-up GAT cells. The ring around the walls is the spectators' stand: keep it
# as scenery, and close it to the fighters.
ARENA = MapCrop(
    bounds=(0, 0, 80, 80),
    rooms=((14, 13, 66, 67),),
    start=(40, 47),
)

if __name__ == "__main__":
    # The extracted data has no external BGM directory. Share an existing theme.
    import_native_stage("pvp_2vs2", "pk_arena", (), __doc__, crop=ARENA, shared_bgm="glast")
