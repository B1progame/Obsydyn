# sh build_all.sh : rebuilds every GLB
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
for m in ps5 xbox switch keyboard mouse monitor; do "$B" --background --factory-startup --python $m.py 2>&1 | grep -E "MODEL|Error|Traceback|File \"|line " | head -8; done
