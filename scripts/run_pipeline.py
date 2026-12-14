import os
import json
import math
import pandas as pd
import numpy as np
from datetime import datetime, timezone
from fetch_polls import fetch_latest_polls

PARTIES = ['LAB', 'CON', 'REF', 'LD', 'GRN', 'SNP', 'PC', 'OTH']

PARTY_FULL_NAMES = {
    'LAB': 'Labour', 'CON': 'Conservatives', 'REF': 'Reform UK',
    'LD': 'Lib Dems', 'GRN': 'Greens', 'SNP': 'SNP',
    'PC': 'Plaid Cymru', 'OTH': 'Others'
}

NAT_2024 = {
    'LAB': 33.7, 'CON': 23.7, 'REF': 14.3, 'LD': 12.2,
    'GRN': 6.4, 'SNP': 2.5, 'PC': 0.7, 'OTH': 6.5
}

DEMO_ELASTICITY = {
    'LAB': 0.04, 'CON': -0.02, 'REF': -0.14, 'LD': 0.08,
    'GRN': 0.12, 'SNP': 0.01, 'PC': 0.02, 'OTH': 0.0
}

MODEL_UNCERTAINTY = {'UNS': 3.2, 'RPS': 2.6, 'DEM': 2.2}

DEMO_GROUP_OFFSETS = {
    "gender": {
        "label": "Gender",
        "groups": {
            "Men":   {"LAB": -2.1, "CON": 0.6,  "REF": 4.8,  "LD": -0.8, "GRN": -1.6, "SNP": -0.2, "PC": 0.0, "OTH": -0.7},
            "Women": {"LAB": 2.1,  "CON": -0.6, "REF": -4.6, "LD": 0.8,  "GRN": 1.6,  "SNP": 0.2,  "PC": 0.0, "OTH": 0.5}
        }
    },
    "age": {
        "label": "Age Group",
        "groups": {
            "18–24": {"LAB": 8.5,  "CON": -12.4, "REF": -8.2, "LD": 2.4,  "GRN": 9.6,  "SNP": 0.6,  "PC": 0.2,  "OTH": -0.7},
            "25–49": {"LAB": 4.2,  "CON": -6.8,  "REF": -2.1, "LD": 1.2,  "GRN": 2.8,  "SNP": 0.3,  "PC": 0.1,  "OTH": 0.3},
            "50–64": {"LAB": -2.4, "CON": 2.8,   "REF": 3.4,  "LD": -0.5, "GRN": -2.6, "SNP": -0.2, "PC": 0.0,  "OTH": -0.5},
            "65+":   {"LAB": -7.8, "CON": 13.5,  "REF": 5.2,  "LD": -1.4, "GRN": -4.8, "SNP": -0.5, "PC": -0.1, "OTH": -4.1}
        }
    },
    "past_vote": {
        "label": "2024 General Election Vote",
        "groups": {
            "2024 Labour":       {"LAB": 41.5,  "CON": -18.5, "REF": -14.2, "LD": -3.1, "GRN": 1.8,  "SNP": -1.8, "PC": -0.4, "OTH": -5.3},
            "2024 Conservative": {"LAB": -21.0, "CON": 43.2,  "REF": 4.5,   "LD": -6.4, "GRN": -5.2, "SNP": -2.3, "PC": -0.6, "OTH": -12.2},
            "2024 Reform UK":    {"LAB": -24.5, "CON": -15.8, "REF": 58.0,  "LD": -8.2, "GRN": -5.4, "SNP": -2.4, "PC": -0.6, "OTH": -1.1},
            "2024 Lib Dem":      {"LAB": -14.2, "CON": -14.6, "REF": -15.4, "LD": 51.8, "GRN": 0.4,  "SNP": -2.2, "PC": -0.5, "OTH": -5.3}
        }
    },
    "social_grade": {
        "label": "Social Grade (NRS)",
        "groups": {
            "ABC1 (Middle Class)":  {"LAB": 1.6,  "CON": 2.4,  "REF": -4.8, "LD": 2.2,  "GRN": 1.1,  "SNP": 0.0, "PC": 0.0, "OTH": -2.5},
            "C2DE (Working Class)": {"LAB": -1.8, "CON": -2.6, "REF": 5.4,  "LD": -2.4, "GRN": -1.2, "SNP": 0.0, "PC": 0.0, "OTH": 2.6}
        }
    },
    "nation_region": {
        "label": "Nation & Macro Region",
        "groups": {
            "London":           {"LAB": 9.4,  "CON": -4.2, "REF": -8.5, "LD": 1.8,  "GRN": 3.2,  "SNP": -2.5, "PC": -0.7, "OTH": 1.5},
            "North of England": {"LAB": 4.8,  "CON": -4.6, "REF": 3.6,  "LD": -2.4, "GRN": 0.4,  "SNP": -2.5, "PC": -0.7, "OTH": 1.4},
            "Midlands":         {"LAB": -0.8, "CON": 1.4,  "REF": 3.2,  "LD": -1.8, "GRN": -0.2, "SNP": -2.5, "PC": -0.7, "OTH": 1.4},
            "South of England": {"LAB": -5.2, "CON": 4.6,  "REF": 1.4,  "LD": 4.8,  "GRN": 0.6,  "SNP": -2.5, "PC": -0.7, "OTH": -3.0},
            "Scotland":         {"LAB": -2.4, "CON": -9.8, "REF": -6.2, "LD": -1.8, "GRN": -1.2, "SNP": 27.5, "PC": -0.7, "OTH": -5.4},
            "Wales":            {"LAB": 3.2,  "CON": -5.4, "REF": 2.1,  "LD": -4.2, "GRN": -1.4, "SNP": -2.5, "PC": 12.8, "OTH": -4.6}
        }
    }
}

def safe_float(val, default=0.0):
    try:
        v = float(val)
        return default if (math.isnan(v) or math.isinf(v)) else v
    except (ValueError, TypeError):
        return default

def compute_weighted_average(polls):
    if not polls:
        return NAT_2024.copy(), []
    weights = []
    for idx, p in enumerate(polls[:30]):
        recency = 0.90 ** idx
        size = np.sqrt(min(safe_float(p.get('sample_size'), 1500), 10000) / 1500.0)
        weights.append(recency * size)
    total_w = sum(weights) or 1.0
    avg = {
        party: round(sum(safe_float(polls[i].get(party), 0.0) * weights[i] for i in range(len(weights))) / total_w, 1)
        for party in PARTIES
    }
    norm_weights = [round((w / total_w) * 100, 2) for w in weights]
    return avg, norm_weights
