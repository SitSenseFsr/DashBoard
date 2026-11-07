from posture_eval.metrics.classification import evaluate


def test_known_values():
    y_true = ["P0", "P0", "P1", "P1"]
    y_pred = ["P0", "P1", "P1", "P1"]
    m = evaluate(y_true, y_pred)
    assert m["accuracy"] == 0.75
    # P0: precision 1, recall .5 -> f1 .667 ; P1: precision .667, recall 1 -> f1 .8
    assert abs(m["macro_f1"] - (2 / 3 + 0.8) / 2) < 1e-9
    assert m["per_class"]["P0"]["support"] == 2
    assert set(m["per_class"]) == {"P0", "P1"}  # classes absent from y_true are not averaged
    cm = m["confusion_matrix"]
    assert len(cm) == 6 and cm[0][0] == 1 and cm[0][1] == 1 and cm[1][1] == 2
