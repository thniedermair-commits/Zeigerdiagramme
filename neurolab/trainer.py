"""Trainingsschleife (läuft in eigenem Thread) und Erzeugung der Visualisierungsdaten."""
import base64
import contextlib
import math
import os
import threading
import time
import traceback
from datetime import datetime

import torch
import torch.nn as nn

from data import Data
from models import build_model, count_params

MAX_SHOWN = 12          # so viele Neuronen pro Schicht zeigt der Netz-Graph
GRID = 64               # Auflösung der Entscheidungsgrenze
NEURON_GRID = 24        # Auflösung der Mini-Karten einzelner Neuronen
ARCH_KEYS = ["dataset", "model", "hidden", "activation", "width", "blocks", "batchnorm",
             "dropout", "classes", "noise", "samples", "seed"]


def pick_device():
    if torch.backends.mps.is_available():
        return torch.device("mps"), "Apple GPU (Metal / MPS)"
    if torch.cuda.is_available():
        return torch.device("cuda"), f"NVIDIA GPU ({torch.cuda.get_device_name(0)})"
    return torch.device("cpu"), f"CPU ({os.cpu_count()} Kerne)"


def b64(t):
    t = t.detach().to("cpu").round().clamp(0, 255).to(torch.uint8).contiguous()
    return base64.b64encode(t.numpy().tobytes()).decode()


def sym_u8(t, dims=None):
    """Symmetrisch um 0 auf 0..255 abbilden (128 = null) – für Gewichte/Aktivierungen."""
    m = t.abs().amax(dim=dims, keepdim=True) if dims else t.abs().max()
    return t / m.clamp_min(1e-8) * 127.5 + 127.5


def minmax_u8(t, dims):
    lo, hi = t.amin(dim=dims, keepdim=True), t.amax(dim=dims, keepdim=True)
    return (t - lo) / (hi - lo).clamp_min(1e-8) * 255


def r4(xs):
    return [round(float(v), 4) for v in xs]


class Trainer:
    def __init__(self, root):
        self.root = root
        self.ckpt_dir = os.path.join(root, "checkpoints")
        self.device, self.device_name = pick_device()
        self.lock = threading.Lock()          # schützt self.state
        self.model_lock = threading.RLock()   # schützt Modellzugriffe (Training vs. Live-Vorhersage)
        self.stop_event = threading.Event()
        self.paused = False
        self.thread = None
        self.model = self.data = self.cfg = None
        self.probe = None
        self.last_confusion = None
        self.state = self._fresh_state("idle")

    # ------------------------------------------------------------------ Zustand
    def _fresh_state(self, status):
        return {
            "status": status, "message": "", "epoch": 0, "epochs": 0, "step": 0, "total_steps": 0,
            "history": {"step": [], "loss": [], "acc": [], "lr": []}, "epoch_hist": [],
            "viz": None, "viz_version": 0, "params": 0, "samples_per_sec": 0.0,
            "elapsed": 0.0, "paused": False, "cfg": None, "amp": False,
        }

    def _set(self, **kw):
        with self.lock:
            self.state.update(kw)

    def public_state(self, known_viz=-1):
        with self.lock:
            s = dict(self.state)
            s["history"] = {k: list(v) for k, v in self.state["history"].items()}
            s["epoch_hist"] = list(self.state["epoch_hist"])
            if known_viz == s["viz_version"]:
                s["viz"] = None
        return s

    def info(self):
        return {
            "device": self.device_name, "device_type": self.device.type,
            "torch": torch.__version__, "checkpoints": self.list_checkpoints(),
        }

    # ------------------------------------------------------------------ Steuerung
    def start(self, cfg):
        if self.thread and self.thread.is_alive():
            raise RuntimeError("Es läuft bereits ein Training. Bitte zuerst stoppen.")
        self.stop_event.clear()
        self.paused = False
        self.thread = threading.Thread(target=self._run, args=(dict(cfg),), daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
        self.paused = False

    def toggle_pause(self):
        self.paused = not self.paused
        self._set(paused=self.paused)
        return self.paused

    # ------------------------------------------------------------------ Checkpoints
    def list_checkpoints(self):
        if not os.path.isdir(self.ckpt_dir):
            return []
        return sorted((f for f in os.listdir(self.ckpt_dir) if f.endswith(".pt")), reverse=True)

    def save(self):
        with self.model_lock:
            if self.model is None:
                raise RuntimeError("Noch kein Modell vorhanden.")
            os.makedirs(self.ckpt_dir, exist_ok=True)
            hist = self.state["epoch_hist"]
            acc = hist[-1]["val_acc"] if hist else None
            name = f"{self.cfg['dataset']}_{self.cfg.get('model', 'mlp')}_{datetime.now():%Y%m%d-%H%M%S}"
            if acc is not None:
                name += f"_{acc * 100:.1f}pct"
            path = os.path.join(self.ckpt_dir, name + ".pt")
            state = {k: v.detach().cpu() for k, v in self.model.state_dict().items()}
            torch.save({"cfg": {k: self.cfg.get(k) for k in ARCH_KEYS}, "state": state}, path)
        return os.path.basename(path)

    # ------------------------------------------------------------------ Training
    def _run(self, cfg):
        with self.lock:
            self.state = self._fresh_state("loading")
        try:
            ckpt = None
            if cfg.get("checkpoint"):
                ckpt = torch.load(os.path.join(self.ckpt_dir, os.path.basename(cfg["checkpoint"])),
                                  map_location="cpu", weights_only=True)
                cfg.update({k: v for k, v in ckpt["cfg"].items() if v is not None})
            torch.manual_seed(int(cfg.get("seed", 0)))
            self._set(cfg=cfg, message="Lade Daten … (beim ersten Mal wird der Datensatz heruntergeladen)")
            data = Data(cfg, self.device, os.path.join(self.root, "data"))
            model = build_model(cfg, data).to(self.device)
            if ckpt:
                model.load_state_dict(ckpt["state"])
            dev = self.device

            epochs = int(cfg.get("epochs", 10))
            bs = max(2, int(cfg.get("batch_size", 128)))
            lr = float(cfg.get("lr", 1e-3))
            wd = float(cfg.get("weight_decay", 0.0))
            n_train = len(data.x_train)
            spe = math.ceil(n_train / bs)
            total = max(1, epochs * spe)

            if cfg.get("optimizer") == "sgd":
                opt = torch.optim.SGD(model.parameters(), lr=lr, momentum=0.9, nesterov=True, weight_decay=wd)
            else:
                opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=wd)
            sched_name = cfg.get("scheduler", "onecycle")
            if sched_name == "onecycle":
                sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=total, pct_start=0.25)
            elif sched_name == "cosine":
                warm = max(1, total // 20)
                sched = torch.optim.lr_scheduler.LambdaLR(
                    opt, lambda s: min(1.0, (s + 1) / warm) * 0.5 * (1 + math.cos(math.pi * min(s, total) / total)))
            else:
                sched = None
            loss_fn = nn.CrossEntropyLoss(label_smoothing=float(cfg.get("label_smoothing", 0.0)))
            clip = float(cfg.get("grad_clip", 1.0))

            amp_ctx = contextlib.nullcontext
            amp_on = False
            if cfg.get("amp") and dev.type in ("mps", "cuda"):
                try:
                    with torch.autocast(dev.type, dtype=torch.float16):
                        model(data.prepare(data.x_train[:2]))
                    amp_ctx = lambda: torch.autocast(dev.type, dtype=torch.float16)
                    amp_on = True
                except Exception:
                    pass

            g = torch.Generator().manual_seed(1)
            self.probe = torch.randperm(len(data.x_val), generator=g)[:16].to(dev)
            with self.model_lock:
                self.model, self.data, self.cfg = model, data, cfg
                self.last_confusion = None
            self._set(status="training", message="", epochs=epochs, total_steps=epochs * spe,
                      params=count_params(model), amp=amp_on)
            self._snapshot()

            viz_every = 0.35 if data.kind == "toy" else 1.5
            step, t0 = 0, time.time()
            last_viz = last_log = time.time()
            win_loss = torch.zeros((), device=dev)
            win_correct = torch.zeros((), device=dev)
            win_n, win_t = 0, time.time()
            log_stride = 1
            log_count = 0

            for ep in range(epochs):
                if self.stop_event.is_set():
                    break
                model.train()
                perm = torch.randperm(n_train, device=dev)
                for i in range(spe):
                    while self.paused and not self.stop_event.is_set():
                        time.sleep(0.1)
                    if self.stop_event.is_set():
                        break
                    idx = perm[i * bs:(i + 1) * bs]
                    if len(idx) < 2:
                        continue
                    xb = data.prepare(data.x_train[idx], train=True)
                    yb = data.y_train[idx]
                    with self.model_lock:
                        model.train()
                        with amp_ctx():
                            out = model(xb)
                            loss = loss_fn(out.float(), yb)
                        opt.zero_grad(set_to_none=True)
                        loss.backward()
                        if clip > 0:
                            nn.utils.clip_grad_norm_(model.parameters(), clip)
                        opt.step()
                        if sched:
                            sched.step()
                    step += 1
                    win_loss += loss.detach() * len(idx)
                    win_correct += (out.detach().argmax(1) == yb).sum()
                    win_n += len(idx)

                    now = time.time()
                    if now - last_log > 0.15:
                        log_count += 1
                        if log_count % log_stride == 0:
                            self._log(step, (win_loss / win_n).item(), (win_correct / win_n).item(),
                                      opt.param_groups[0]["lr"])
                            if len(self.state["history"]["step"]) > 1500:
                                self._thin_history()
                                log_stride *= 2
                        self._set(step=step, epoch=ep + 1, elapsed=now - t0,
                                  samples_per_sec=win_n / max(now - win_t, 1e-6))
                        win_loss.zero_(); win_correct.zero_()
                        win_n, win_t, last_log = 0, now, now
                    if now - last_viz > viz_every:
                        self._snapshot()
                        last_viz = time.time()
                if self.stop_event.is_set():
                    break
                self._end_epoch(ep + 1, loss_fn, opt, time.time() - t0)

            if epochs == 0:
                self._end_epoch(0, loss_fn, opt, 0.0)
            self._set(status="stopped" if self.stop_event.is_set() else "done", step=step,
                      elapsed=time.time() - t0, message="")
            self._snapshot()
        except Exception as e:  # Fehler im Dashboard anzeigen statt still zu sterben
            traceback.print_exc()
            self._set(status="error", message=f"{type(e).__name__}: {e}")

    def _log(self, step, loss, acc, lr):
        with self.lock:
            h = self.state["history"]
            h["step"].append(step); h["loss"].append(round(loss, 5))
            h["acc"].append(round(acc, 5)); h["lr"].append(lr)

    def _thin_history(self):
        with self.lock:
            h = self.state["history"]
            for k in h:
                h[k] = h[k][::2]

    @torch.no_grad()
    def _evaluate(self, loss_fn):
        model, data = self.model, self.data
        k = data.num_classes
        conf = torch.zeros(k * k, device=self.device, dtype=torch.long)
        loss_sum = torch.zeros((), device=self.device)
        with self.model_lock:
            was = model.training
            model.eval()
            for i in range(0, len(data.x_val), 1000):
                x = data.prepare(data.x_val[i:i + 1000])
                y = data.y_val[i:i + 1000]
                out = model(x).float()
                loss_sum += loss_fn(out, y) * len(y)
                conf += torch.bincount(y * k + out.argmax(1), minlength=k * k)
            model.train(was)
        conf = conf.view(k, k).cpu()
        n = int(conf.sum())
        return float(loss_sum) / max(n, 1), float(conf.diag().sum()) / max(n, 1), conf

    def _end_epoch(self, ep, loss_fn, opt, elapsed):
        vloss, vacc, conf = self._evaluate(loss_fn)
        h = self.state["history"]
        tl = h["loss"][-1] if h["loss"] else None
        ta = h["acc"][-1] if h["acc"] else None
        with self.lock:
            self.state["epoch_hist"].append({
                "epoch": ep, "val_loss": round(vloss, 5), "val_acc": round(vacc, 5),
                "train_loss": tl, "train_acc": ta, "lr": opt.param_groups[0]["lr"], "time": round(elapsed, 1)})
        self.last_confusion = conf.tolist()
        self._set(epoch=ep)
        self._snapshot()

    # ------------------------------------------------------------------ Visualisierung
    @torch.no_grad()
    def _snapshot(self):
        with self.model_lock:
            model, data = self.model, self.data
            if model is None:
                return
            was = model.training
            model.eval()
            try:
                viz = {"kind": data.kind, "model": model.kind, "classes": data.class_names,
                       "layers": self._layer_stats(model), "confusion": self.last_confusion}
                xp = data.prepare(data.x_val[self.probe])
                out, rec = model(xp, record=True)
                if model.kind == "mlp":
                    viz["graph"] = self._mlp_graph(model, data, rec)
                else:
                    viz["graph"] = {"blocks": self._cnn_blocks(model, data, rec)}
                    viz["fmaps"] = self._fmaps([r[:1] for r in rec], model)
                if data.kind == "toy":
                    viz.update(self._toy_viz(model, data))
                else:
                    viz["gallery"] = self._gallery(data, out)
                    viz["filters"] = self._filters(model, data)
            finally:
                model.train(was)
        with self.lock:
            self.state["viz"] = viz
            self.state["viz_version"] += 1

    def _layer_stats(self, model):
        rows = []
        for name, p in model.named_parameters():
            if p.dim() < 2:
                continue
            w = p.detach().float()
            m = float(w.abs().max()) or 1.0
            hist = torch.histc(w.flatten().cpu(), bins=24, min=-m, max=m)
            rows.append({
                "name": name.replace(".weight", ""), "shape": list(p.shape), "max": round(m, 4),
                "hist": [int(v) for v in hist], "norm": round(float(w.norm()), 4),
                "grad": round(float(p.grad.norm()), 6) if p.grad is not None else None,
            })
        return rows

    def _mlp_graph(self, model, data, rec):
        sizes = model.sizes
        layers, edges = [], []
        image_in = data.kind == "image"
        for li, size in enumerate(sizes):
            shown = list(range(min(size, MAX_SHOWN))) if not (li == 0 and image_in) else []
            act = None
            if 0 < li < len(sizes) - 1:
                act = r4(rec[li - 1][:, :len(shown)].mean(0))
            layers.append({"size": size, "shown": len(shown), "act": act})
        for li, lin in enumerate(model.linears):
            n_in, n_out = layers[li]["shown"], layers[li + 1]["shown"]
            w = lin.weight.detach()[:n_out, :n_in].float().cpu()
            edges.append([r4(row) for row in w])
        return {"layers": layers, "edges": edges}

    def _cnn_blocks(self, model, data, rec):
        blocks = [{"name": "Eingabe", "shape": list(data.input_shape), "act": None}]
        for name, r in zip(model.stage_names, rec):
            blocks.append({"name": name, "shape": list(r.shape[1:]), "act": round(float(r.mean()), 4)})
        blocks.append({"name": "Ausgabe", "shape": [data.num_classes], "act": None})
        return blocks

    def _fmaps(self, rec, model):
        maps = []
        for name, r in zip(model.stage_names, rec):
            r = r[0, :8].float()
            maps.append({"name": name, "n": r.shape[0], "h": r.shape[1], "w": r.shape[2],
                         "data": b64(minmax_u8(r, (1, 2)))})
        return maps

    def _toy_viz(self, model, data):
        x0, x1, y0, y1 = data.bounds
        xs = torch.linspace(x0, x1, GRID, device=self.device)
        ys = torch.linspace(y1, y0, GRID, device=self.device)  # Zeile 0 = oben
        gy, gx = torch.meshgrid(ys, xs, indexing="ij")
        grid = torch.stack([gx.flatten(), gy.flatten()], 1)
        probs = torch.softmax(model(grid).float(), 1)
        conf, pred = probs.max(1)
        k = data.num_classes
        conf_n = (conf - 1 / k) / (1 - 1 / k)
        # Mini-Karten: Aktivierung jedes gezeigten Neurons über die Ebene
        xs2 = torch.linspace(x0, x1, NEURON_GRID, device=self.device)
        ys2 = torch.linspace(y1, y0, NEURON_GRID, device=self.device)
        gy2, gx2 = torch.meshgrid(ys2, xs2, indexing="ij")
        _, rec = model(torch.stack([gx2.flatten(), gy2.flatten()], 1), record=True)
        neurons = []
        for r in rec:
            a = r[:, :MAX_SHOWN].float().T  # (neuronen, punkte)
            neurons.append(b64(sym_u8(a, (1,))))
        xt, yt = data.x_train[:900].cpu(), data.y_train[:900].cpu()
        xv, yv = data.x_val[:300].cpu(), data.y_val[:300].cpu()
        return {
            "bounds": data.bounds, "grid": GRID, "pred": b64(pred.float()), "conf": b64(conf_n * 255),
            "neuron_grid": NEURON_GRID, "neurons": neurons,
            "points": {"train": [[round(float(a), 3), round(float(b), 3), int(c)] for (a, b), c in zip(xt, yt)],
                       "val": [[round(float(a), 3), round(float(b), 3), int(c)] for (a, b), c in zip(xv, yv)]},
        }

    def _gallery(self, data, out):
        probs = torch.softmax(out.float(), 1)
        top = probs.topk(3, 1)
        imgs = data.x_val[self.probe]
        c, h, w = data.input_shape
        return {"c": c, "h": h, "w": w, "items": [
            {"img": b64(imgs[i].float()), "true": int(data.y_val[self.probe[i]]),
             "top": [[int(j), round(float(p), 4)] for p, j in zip(top.values[i], top.indices[i])]}
            for i in range(len(imgs))]}

    def _filters(self, model, data):
        if model.kind == "cnn":
            w = model.stem[0].weight.detach().float()[:32]   # (n, C, 3, 3)
            n, c, h, ww = w.shape
            if c == 3:
                return {"n": n, "c": 3, "h": h, "w": ww, "mode": "rgb", "data": b64(minmax_u8(w, (1, 2, 3)))}
            return {"n": n, "c": 1, "h": h, "w": ww, "mode": "sym", "data": b64(sym_u8(w, (1, 2, 3)))}
        w = model.linears[0].weight.detach().float()[:24]
        c, h, ww = data.input_shape
        w = w.view(-1, c, h, ww)
        if c == 3:
            return {"n": len(w), "c": 3, "h": h, "w": ww, "mode": "rgb", "data": b64(minmax_u8(w, (1, 2, 3)))}
        return {"n": len(w), "c": 1, "h": h, "w": ww, "mode": "sym", "data": b64(sym_u8(w, (1, 2, 3)))}

    # ------------------------------------------------------------------ Live-Vorhersage
    @torch.no_grad()
    def predict(self, payload):
        with self.model_lock:
            model, data = self.model, self.data
            if model is None:
                raise RuntimeError("Noch kein Modell – bitte zuerst trainieren oder laden.")
            was = model.training
            model.eval()
            try:
                if data.kind == "toy":
                    x = torch.tensor([payload["point"]], dtype=torch.float32, device=self.device)
                else:
                    c, h, w = data.input_shape
                    px = torch.tensor(payload["image"], dtype=torch.float32, device=self.device)
                    x = px.view(1, 1, h, w).expand(1, c, h, w).contiguous()
                    x = data.normalize_float(x)
                out, rec = model(x, record=True)
                res = {"probs": r4(torch.softmax(out.float(), 1)[0])}
                if model.kind == "mlp":
                    res["acts"] = [r4(r[0, :MAX_SHOWN]) for r in rec]
                else:
                    res["fmaps"] = self._fmaps(rec, model)
                return res
            finally:
                model.train(was)
