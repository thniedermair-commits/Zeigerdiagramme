# NeuroLab – neuronale Netze live trainieren und verstehen

Ein lokales Labor für neuronale Netze: Du trainierst echte PyTorch-Modelle auf der **Apple-GPU deines MacBooks (Metal/MPS)**
und siehst im Browser live, was im Netz passiert – Gewichte, Aktivierungen, Entscheidungsgrenzen, Filter, Feature-Maps, Fehler.

## Starten (macOS, Apple Silicon)

```bash
cd neurolab
./start.sh
```

oder `NeuroLab.command` im Finder doppelklicken (beim ersten Mal: Rechtsklick → Öffnen).
Beim ersten Start wird eine virtuelle Umgebung `.venv` angelegt und PyTorch installiert.
Danach öffnet sich das Dashboard unter <http://127.0.0.1:8765>. Oben links im Dashboard sollte **„Apple GPU (Metal / MPS)“** stehen.

Du brauchst Python 3.10 oder neuer, zum Beispiel über `brew install python@3.12` oder von python.org.
Die Bilddatensätze werden beim ersten Training automatisch in `neurolab/data/` heruntergeladen.

## Was du ausprobieren kannst

| Aufgabe | Modell | Was man sieht |
|---|---|---|
| Spirale, Monde, Kreise, XOR, Cluster (2D) | MLP | Entscheidungsgrenze in Echtzeit, Mini-Karte für jedes einzelne Neuron, Live-Vorhersage unter dem Mauszeiger |
| MNIST (Ziffern) | MLP oder ResNet-CNN | Selbst eine Ziffer zeichnen und live erkennen lassen, gelernte Filter, Feature-Maps, Konfusionsmatrix |
| Fashion-MNIST (Kleidung) | MLP oder ResNet-CNN | wie MNIST, schwieriger (Hemd vs. T-Shirt …) |
| CIFAR-10 (Farbfotos) | ResNet-CNN | Farbfilter, Vorhersagen auf Fotos, Verwechslungen (Katze ↔ Hund) |

**Für alle Aufgaben:** Lernkurven für Loss und Genauigkeit (Training und Test, mit Fadenkreuz), ein Netz-Graph mit eingefärbten Gewichten und Aktivierungen,
Histogramme der Gewichte und Gradienten-Normen je Schicht. Modelle lassen sich speichern, wieder laden und weitertrainieren.

Ideen für Experimente:
- Spirale mit nur einer verdeckten Schicht `4` → das Netz scheitert. Dann `32,32,16` → es klappt. Warum?
- Aktivierung `sigmoid` statt `tanh` bei tiefen Netzen: In „Schichten unter der Lupe“ werden die Gradienten winzig.
- Rauschen hoch, Datenpunkte klein, viele Epochen: Der Test-Loss steigt wieder (Overfitting). Dropout oder Weight Decay helfen.
- Lernrate 0.1 mit AdamW: Der Loss springt oder explodiert.

## Leistung

- Alle Daten liegen komplett auf der GPU, auch die Augmentierung (Verschieben, Spiegeln) läuft dort. Es gibt keinen DataLoader-Engpass.
- Optimierung mit AdamW oder SGD + Nesterov, One-Cycle- oder Kosinus-Lernratenplan, Gradient Clipping, Label Smoothing, BatchNorm, Dropout.
- Optional Mixed Precision (float16) auf der GPU.
- Richtwerte für ein MacBook Air M3 mit den empfohlenen Einstellungen:
  - MNIST mit CNN: etwa 99,4–99,6 % in wenigen Minuten
  - Fashion-MNIST: etwa 93–94 %
  - CIFAR-10 (Breite 32, 2 Blöcke, 20 Epochen): etwa 88–90 %
  - Mit Breite 64 und mehr Epochen geht mehr, das dauert aber entsprechend länger. Das Air hat keinen Lüfter und taktet bei langen Läufen etwas herunter.

## Aufbau

| Datei | Aufgabe |
|---|---|
| `server.py` | lokaler HTTP-Server (nur Standardbibliothek) und JSON-API |
| `trainer.py` | Trainingsschleife im Hintergrund-Thread, Erzeugung der Visualisierungsdaten, Live-Vorhersage |
| `models.py` | MLP und kompaktes ResNet; beide können Zwischenaktivierungen ausgeben |
| `data.py` | 2D-Datensätze, MNIST, Fashion-MNIST, CIFAR-10, GPU-Augmentierung |
| `static/` | Dashboard (HTML/CSS/JS ohne externe Bibliotheken, läuft offline) |

Optionen: `./start.sh --port 9000` oder `./start.sh --no-browser`.
