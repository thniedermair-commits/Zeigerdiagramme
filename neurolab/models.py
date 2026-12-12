"""Modelle für NeuroLab: ein flexibles MLP und ein kompaktes ResNet-CNN.

Beide Modelle können beim Vorwärtsdurchlauf ihre Zwischenaktivierungen
zurückgeben (record=True), damit das Dashboard „ins Netz hineinschauen“ kann.
"""
import torch
import torch.nn as nn

ACTIVATIONS = {
    "relu": nn.ReLU,
    "gelu": nn.GELU,
    "silu": nn.SiLU,
    "tanh": nn.Tanh,
    "leaky_relu": lambda: nn.LeakyReLU(0.1),
    "sigmoid": nn.Sigmoid,
}


def make_act(name):
    return ACTIVATIONS.get(name, nn.ReLU)()


class MLP(nn.Module):
    """Vollvernetztes Netz: Eingabe -> [Linear -> (BatchNorm) -> Aktivierung -> Dropout]* -> Ausgabe."""

    kind = "mlp"

    def __init__(self, in_dim, hidden, out_dim, act="relu", dropout=0.0, batchnorm=False):
        super().__init__()
        sizes = [in_dim] + list(hidden) + [out_dim]
        self.sizes = sizes
        self.linears = nn.ModuleList(nn.Linear(a, b) for a, b in zip(sizes[:-1], sizes[1:]))
        self.norms = nn.ModuleList(
            (nn.BatchNorm1d(h) if batchnorm else nn.Identity()) for h in hidden
        )
        self.acts = nn.ModuleList(make_act(act) for _ in hidden)
        self.drop = nn.Dropout(dropout) if dropout > 0 else nn.Identity()

    def forward(self, x, record=False):
        x = x.flatten(1)
        recorded = []
        for lin, norm, act in zip(self.linears[:-1], self.norms, self.acts):
            x = act(norm(lin(x)))
            if record:
                recorded.append(x)
            x = self.drop(x)
        out = self.linears[-1](x)
        return (out, recorded) if record else out


class ResBlock(nn.Module):
    def __init__(self, cin, cout, stride, act):
        super().__init__()
        self.conv1 = nn.Conv2d(cin, cout, 3, stride, 1, bias=False)
        self.bn1 = nn.BatchNorm2d(cout)
        self.conv2 = nn.Conv2d(cout, cout, 3, 1, 1, bias=False)
        self.bn2 = nn.BatchNorm2d(cout)
        self.act1 = make_act(act)
        self.act2 = make_act(act)
        self.skip = nn.Identity()
        if stride != 1 or cin != cout:
            self.skip = nn.Sequential(nn.Conv2d(cin, cout, 1, stride, bias=False), nn.BatchNorm2d(cout))

    def forward(self, x):
        y = self.act1(self.bn1(self.conv1(x)))
        y = self.bn2(self.conv2(y))
        return self.act2(y + self.skip(x))


class CNN(nn.Module):
    """Kompaktes ResNet: Stem + 3 Stufen (Breite w, 2w, 4w) + globales Pooling + Klassifikator."""

    kind = "cnn"

    def __init__(self, in_ch, num_classes, width=32, blocks=1, act="relu", dropout=0.0):
        super().__init__()
        w = width
        self.stem = nn.Sequential(nn.Conv2d(in_ch, w, 3, 1, 1, bias=False), nn.BatchNorm2d(w), make_act(act))
        chans = [w, 2 * w, 4 * w]
        stages, cin = [], w
        for i, c in enumerate(chans):
            layers = []
            for b in range(blocks):
                layers.append(ResBlock(cin, c, 2 if (b == 0 and i > 0) else 1, act))
                cin = c
            stages.append(nn.Sequential(*layers))
        self.stages = nn.ModuleList(stages)
        self.pool = nn.AdaptiveAvgPool2d(1)
        self.drop = nn.Dropout(dropout) if dropout > 0 else nn.Identity()
        self.fc = nn.Linear(cin, num_classes)
        self.stage_names = ["Stem", "Stufe 1", "Stufe 2", "Stufe 3"]

    def forward(self, x, record=False):
        recorded = []
        x = self.stem(x)
        if record:
            recorded.append(x)
        for st in self.stages:
            x = st(x)
            if record:
                recorded.append(x)
        out = self.fc(self.drop(self.pool(x).flatten(1)))
        return (out, recorded) if record else out


def build_model(cfg, data):
    act = cfg.get("activation", "relu")
    dropout = float(cfg.get("dropout", 0.0))
    if cfg.get("model") == "cnn" and data.kind == "image":
        return CNN(data.input_shape[0], data.num_classes, width=int(cfg.get("width", 32)),
                   blocks=int(cfg.get("blocks", 1)), act=act, dropout=dropout)
    hidden = [int(h) for h in str(cfg.get("hidden", "64,64")).replace(";", ",").split(",") if h.strip()]
    in_dim = 1
    for s in data.input_shape:
        in_dim *= s
    return MLP(in_dim, hidden, data.num_classes, act=act, dropout=dropout,
               batchnorm=bool(cfg.get("batchnorm", False)))


def count_params(model):
    return sum(p.numel() for p in model.parameters() if p.requires_grad)
