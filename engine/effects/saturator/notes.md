# Saturation

A tanh curve with first-order antiderivative anti-aliasing (Parker, Zavalishin and Le Bivic,
DAFx 2016), run at twice the sample rate while mixing and four times for export. Drive turns the
input up; the output is turned down by the square root of the drive, so quiet sounds still grow
louder. The test measures what folds back from a loud 5 kHz tone and checks that both rates delay by
the same 31 samples, which the engine evens out across all sounds.
