"""blender ... --python views.py -- model=ps5 render=prefix : back, rear-quarter and low views of a model."""
import os, sys, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
a = args()
importlib.import_module(a['model']).build()
render(a['render'], views={'quarter': (-0.75, -0.9, 0.85), 'front': (-0.2, -1, 0.3)}, size=(1000, 720))
