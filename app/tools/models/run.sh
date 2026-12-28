# sh run.sh <script> <picture prefix>   (rebuilds one model and renders review pictures)
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
if [ -n "$2" ]; then "$B" --background --factory-startup --python "$1" -- render="$2" 2>&1; else "$B" --background --factory-startup --python "$1" 2>&1; fi | grep -E "MODEL|Error|Traceback|File \"|line " | head -20
