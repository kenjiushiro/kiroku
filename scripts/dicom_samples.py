"""Generate a local MR phantom. No input files or patient data."""
from pathlib import Path
import numpy as np
import imagecodecs
from pydicom import Dataset, FileMetaDataset
from pydicom.uid import JPEGLosslessSV1, MRImageStorage, generate_uid
from pydicom.encaps import encapsulate

root = Path(".local/dicom-samples")
study = generate_uid()
y, x = np.ogrid[:256, :256]
for number, count in enumerate([10, 15, 20, 20, 20, 24, 30], 1):
    folder = root / str(number)
    folder.mkdir(parents=True, exist_ok=True)
    series = generate_uid()
    for i in range(count):
        ds = Dataset()
        ds.file_meta = FileMetaDataset()
        ds.file_meta.TransferSyntaxUID = JPEGLosslessSV1
        ds.SOPClassUID = MRImageStorage
        ds.StudyInstanceUID = study
        ds.SeriesInstanceUID = series
        ds.SOPInstanceUID = generate_uid()
        ds.SeriesNumber = number
        ds.SeriesDescription = "Phantom " + str(number)
        ds.InstanceNumber = count - i
        ds.Modality = "MR"
        ds.Rows = ds.Columns = 256
        ds.BitsAllocated = 16
        ds.BitsStored = 12
        ds.HighBit = 11
        ds.PixelRepresentation = 0
        ds.PhotometricInterpretation = "MONOCHROME2"
        ds.SamplesPerPixel = 1
        ds.ImagePositionPatient = [0, 0, 3*i]
        ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
        ds.PixelSpacing = [1, 1]
        ds.SliceThickness = 3
        ds.WindowCenter, ds.WindowWidth = 2048, 4096
        disk = (x-128)**2 + (y-128)**2 < 110**2
        dot = (x-50-5*i)**2 + (y-24-8*number)**2 < 19**2
        # The center gets brighter with spatial order, opposite to filenames.
        image = np.where(dot, 4095, disk*(400+90*i)).astype(np.uint16)
        frame = imagecodecs.jpeg8_encode(image, lossless=True, predictor=1, bitspersample=12)
        ds.PixelData = encapsulate([frame])
        ds["PixelData"].is_undefined_length = True
        ds.save_as(folder / f"{count-i:03}.dcm", enforce_file_format=True)
