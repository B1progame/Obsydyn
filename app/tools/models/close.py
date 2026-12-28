"""blender --python close.py -- model=ps5 render=prefix : top view and a close-up of the keys."""
import os, sys, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
a = args()
importlib.import_module(a['model']).build()
render(a['render'], views={'top': (0, -0.001, 1), 'quarter': (-0.75, -0.9, 0.85), 'front': (-0.1, -1, 0.35), 'side': (1, -0.1, 0.35)}, size=(1000, 720))
