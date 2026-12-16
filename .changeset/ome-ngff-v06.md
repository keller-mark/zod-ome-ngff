---
"zod-ome-ngff": minor
---

Add support for OME-NGFF v0.6 via the new `zod-ome-ngff/0.6` sub-package (also exported as `v06` from the package root). It covers the RFC-5 coordinate systems and all coordinate transformation types (identity, mapAxis, projectAxis, scale, translation, affine, rotation, bijection, sequence, byDimension, displacements, coordinates), the new `scene` metadata, the labels group, and the image, label, plate, well, bioformats2raw and OME (series) metadata, together with strict variants. `zod-ome-ngff/latest` now points to v0.6 (previously v0.5).

Widen the `zod` peer dependency to `^3.0.0 || ^4.0.0`. All modules are tested with both zod 3 and zod 4.
