"""The five classifiers of design doc table 9. Distance/linear models are standardized.

SVM is wrapped in CalibratedClassifierCV so every model can give class probabilities
(the dashboard shows a prediction score)."""

from __future__ import annotations

from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

SEED = 0

MODELS = {
    "svm": lambda: make_pipeline(
        StandardScaler(), CalibratedClassifierCV(SVC(random_state=SEED), ensemble=False)
    ),
    "knn": lambda: make_pipeline(StandardScaler(), KNeighborsClassifier()),
    "decision_tree": lambda: DecisionTreeClassifier(random_state=SEED),
    "random_forest": lambda: RandomForestClassifier(n_estimators=200, random_state=SEED),
    "logistic_regression": lambda: make_pipeline(
        StandardScaler(), LogisticRegression(max_iter=1000, random_state=SEED)
    ),
}


def make_model(name: str) -> Pipeline:
    if name not in MODELS:
        raise ValueError(f"unknown model {name!r}; use one of {sorted(MODELS)}")
    return MODELS[name]()
