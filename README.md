Test the app

python -m http.server 8000      

User Study links:

https://hozgurde.github.io/gesture-study/?study=study1_k

https://hozgurde.github.io/gesture-study/?study=study2_compare

https://hozgurde.github.io/gesture-study/?study=study3a_together

https://hozgurde.github.io/gesture-study/?study=study3b_separate

Test version of Study 1 (3 practice, 10 videos, 3 attention checks; the data file is downloaded):

https://hozgurde.github.io/gesture-study/?study=study1_k_test

Simulated participants and the results report

python tools/serve_sim.py                          # then open http://localhost:8000/simulate.html
python tools/report_results.py results/sim         # writes results/sim/report.html
python tools/report_results.py results/            # same for the real data (DataPipe CSVs)
