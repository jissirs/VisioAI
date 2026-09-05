"""Fine-tune YOLOv8n on the battery electrode coating defect dataset.

Usage:
    .venv/Scripts/python.exe train.py
"""
from ultralytics import YOLO

def main():
    model = YOLO("yolov8n.pt")  # pretrained COCO weights as the starting point
    model.train(
        data="dataset/data.yaml",
        epochs=60,
        imgsz=640,
        batch=16,
        patience=15,       # stop early if val loss stalls for 15 epochs
        project="runs",
        name="battery-defect",
        device=0,          # GPU 0 (RTX 4050)
    )

if __name__ == "__main__":
    main()
