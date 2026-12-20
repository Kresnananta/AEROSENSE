# Ringkasan pelatihan aerosense-gru-v7-20261029T044222Z

- Data: 120 seri (120 publik), window train/val/test = {'train': 21000, 'val': 4500, 'test': 4500}
- Parameter: 24682, epoch terbaik 78, waktu training 229 s
- Selisih NumPy vs PyTorch: 9.2e-07; inferensi NumPy 1.46 ms/window

| Model | Accuracy | Balanced acc | Precision | Recall | F1 (macro) |
|---|---|---|---|---|---|
| GRU | 0.9787 | 0.9530 | 0.9182 | 0.9181 | 0.9171 |
| MA-residual | 0.9533 | 0.8481 | 0.9162 | 0.7052 | 0.7925 |
| Hampel | 0.9574 | 0.8981 | 0.8677 | 0.8169 | 0.8415 |
| GRU + Hampel | 0.9781 | 0.9511 | 0.9186 | 0.9143 | 0.9143 |

Metrik dihitung pada data test dengan ambang per kanal dari validation.
Data simulasi dan kerusakan buatan; kinerja di lapangan perlu divalidasi dengan data asli.
