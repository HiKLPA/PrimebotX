# primbot-q1-urdf
URDF models, meshes, configurations and simulation resources for the Primbot Q1 robot.

The browser acceptance page uses these files as its source of truth. Rebuild
its generated GLB with:

```bash
python scripts/build_q1_official_glb.py --profile q1
node frontend/tests/q1_official_test.mjs
```
