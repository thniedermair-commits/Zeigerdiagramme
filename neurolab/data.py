"""Datensätze für NeuroLab.

* 2D-Spielzeugdaten (Spirale, Monde, Kreise, XOR, Cluster): ideal, um
  Entscheidungsgrenzen und einzelne Neuronen zu sehen.
* Bilddaten (MNIST, Fashion-MNIST, CIFAR-10): werden einmal geladen und
  komplett auf die GPU (MPS) gelegt – kein DataLoader-Engpass.
"""
import math
import os

import torch

FASHION_DE = ["T-Shirt", "Hose", "Pullover", "Kleid", "Mantel", "Sandale", "Hemd", "Sneaker", "Tasche", "Stiefelette"]
CIFAR_DE = ["Flugzeug", "Auto", "Vogel", "Katze", "Hirsch", "Hund", "Frosch", "Pferd", "Schiff", "LKW"]

TOY = {"spiral", "moons", "circles", "xor", "blobs"}
IMAGE = {"mnist", "fashion", "cifar10"}


def _toy(name, n, noise, classes, gen):
    r = lambda *s: torch.rand(*s, generator=gen)
    rn = lambda *s: torch.randn(*s, generator=gen)
    if name == "spiral":
        k = max(2, classes)
        per = n // k
        xs, ys = [], []
        for c in range(k):
            t = r(per) ** 0.8
            ang = t * 3.2 * math.pi + c * 2 * math.pi / k
            pts = torch.stack([t * torch.cos(ang), t * torch.sin(ang)], 1)
            xs.append(pts + rn(per, 2) * noise * 0.25)
            ys.append(torch.full((per,), c))
        return torch.cat(xs) * 1.2, torch.cat(ys), k
    if name == "moons":
        h = n // 2
        a = r(h) * math.pi
        b = r(n - h) * math.pi
        m1 = torch.stack([torch.cos(a), torch.sin(a)], 1)
        m2 = torch.stack([1 - torch.cos(b), 0.5 - torch.sin(b)], 1)
        x = torch.cat([m1, m2]) + rn(n, 2) * noise * 0.2
        x = (x - torch.tensor([0.5, 0.25])) * 0.9
        return x, torch.cat([torch.zeros(h), torch.ones(n - h)]).long(), 2
    if name == "circles":
        h = n // 2
        a = r(n) * 2 * math.pi
        rad = torch.cat([torch.full((h,), 0.45), torch.full((n - h,), 1.0)])
        x = torch.stack([rad * torch.cos(a), rad * torch.sin(a)], 1) + rn(n, 2) * noise * 0.12
        return x * 1.1, torch.cat([torch.zeros(h), torch.ones(n - h)]).long(), 2
    if name == "xor":
        x = (r(n, 2) * 2 - 1) * 1.2
        y = ((x[:, 0] * x[:, 1]) > 0).long()
        return x + rn(n, 2) * noise * 0.1, y, 2
    # blobs
    k = max(2, classes)
    centers = torch.stack([torch.tensor([math.cos(2 * math.pi * c / k), math.sin(2 * math.pi * c / k)]) for c in range(k)]) * 0.9
    y = torch.randint(0, k, (n,), generator=gen)
    x = centers[y] + rn(n, 2) * (0.15 + noise * 0.35)
    return x, y, k


class Data:
    """Hält Trainings-/Validierungsdaten direkt auf dem Rechengerät."""

    def __init__(self, cfg, device, root):
        self.name = cfg.get("dataset", "spiral")
        self.device = device
        self.augment = bool(cfg.get("augment", False))
        if self.name in TOY:
            self._load_toy(cfg)
        elif self.name in IMAGE:
            self._load_image(root)
        else:
            raise ValueError(f"Unbekannter Datensatz: {self.name}")

    # ---------- 2D ----------
    def _load_toy(self, cfg):
        self.kind = "toy"
        gen = torch.Generator().manual_seed(int(cfg.get("seed", 0)))
        n = int(cfg.get("samples", 1200))
        x, y, k = _toy(self.name, n, float(cfg.get("noise", 0.2)), int(cfg.get("classes", 3)), gen)
        perm = torch.randperm(len(x), generator=gen)
        x, y = x[perm].float(), y[perm].long()
        nv = max(1, int(len(x) * 0.2))
        self.x_val, self.y_val = x[:nv].to(self.device), y[:nv].to(self.device)
        self.x_train, self.y_train = x[nv:].to(self.device), y[nv:].to(self.device)
        self.num_classes = k
        self.input_shape = (2,)
        self.class_names = [f"Klasse {i + 1}" for i in range(k)]
        lo = torch.minimum(x.min(0).values, torch.tensor([-1.0, -1.0]))
        hi = torch.maximum(x.max(0).values, torch.tensor([1.0, 1.0]))
        m = max(float((hi - lo).max()) * 0.08, 0.1)
        self.bounds = [float(lo[0]) - m, float(hi[0]) + m, float(lo[1]) - m, float(hi[1]) + m]

    # ---------- Bilder ----------
    def _load_image(self, root):
        from torchvision import datasets  # erst hier importieren: spart Startzeit

        self.kind = "image"
        os.makedirs(root, exist_ok=True)
        cls = {"mnist": datasets.MNIST, "fashion": datasets.FashionMNIST, "cifar10": datasets.CIFAR10}[self.name]
        tr, te = cls(root, train=True, download=True), cls(root, train=False, download=True)

        def to_tensor(ds):
            d = ds.data
            d = torch.as_tensor(d)
            d = d.unsqueeze(1) if d.ndim == 3 else d.permute(0, 3, 1, 2)
            return d.contiguous(), torch.as_tensor(ds.targets).long()

        xtr, ytr = to_tensor(tr)
        xte, yte = to_tensor(te)
        f = xtr.float() / 255
        self.mean = f.mean((0, 2, 3)).view(1, -1, 1, 1).to(self.device)
        self.std = f.std((0, 2, 3)).view(1, -1, 1, 1).to(self.device)
        # uint8 auf der GPU speichern, erst pro Batch in float umwandeln (spart Speicher)
        self.x_train, self.y_train = xtr.to(self.device), ytr.to(self.device)
        self.x_val, self.y_val = xte.to(self.device), yte.to(self.device)
        self.num_classes = 10
        self.input_shape = tuple(xtr.shape[1:])
        self.class_names = {"mnist": [str(i) for i in range(10)], "fashion": FASHION_DE, "cifar10": CIFAR_DE}[self.name]
        self.bounds = None

    def prepare(self, x_raw, train=False):
        """Rohdaten -> normalisierter float-Tensor (mit optionaler GPU-Augmentierung)."""
        if self.kind == "toy":
            return x_raw
        x = x_raw.float() / 255
        if train and self.augment:
            x = self._augment(x)
        return (x - self.mean) / self.std

    def normalize_float(self, x01):
        """Bilder im Bereich 0..1 (z. B. selbst gezeichnet) normalisieren."""
        return (x01 - self.mean) / self.std

    def _augment(self, x):
        n, c, h, w = x.shape
        pad = 3 if h <= 28 else 4
        xp = torch.nn.functional.pad(x, (pad, pad, pad, pad), mode="constant", value=0.0)
        # zufällige Verschiebung (Random Crop) als Index-Gather, komplett auf der GPU
        dx = torch.randint(0, 2 * pad + 1, (n,), device=x.device)
        dy = torch.randint(0, 2 * pad + 1, (n,), device=x.device)
        ar_h = torch.arange(h, device=x.device)
        ar_w = torch.arange(w, device=x.device)
        rows = (dy[:, None] + ar_h[None]).view(n, 1, h, 1).expand(n, c, h, w + 2 * pad)
        xp = torch.gather(xp, 2, rows)
        cols = (dx[:, None] + ar_w[None]).view(n, 1, 1, w).expand(n, c, h, w)
        x = torch.gather(xp, 3, cols)
        if self.name == "cifar10":  # horizontales Spiegeln nur bei natürlichen Bildern sinnvoll
            flip = torch.rand(n, device=x.device) < 0.5
            x = torch.where(flip.view(n, 1, 1, 1), x.flip(3), x)
        return x
