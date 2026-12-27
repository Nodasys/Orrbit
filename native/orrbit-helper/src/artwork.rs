//! The cover Windows shows for a track, as a small square JPEG.
//!
//! Players hand over anything from a 64 px icon to a 1200 px photo, sometimes
//! wider than tall. We crop the middle square, scale it to `SIZE` and encode it
//! once per track, so the app (and, if the person shares it, their contacts)
//! gets a few kilobytes it can show as is.

use windows::core::Result;
use windows::core::HSTRING;
use windows::Foundation::PropertyValue;
use windows::Graphics::Imaging::{
    BitmapAlphaMode, BitmapBounds, BitmapDecoder, BitmapEncoder, BitmapInterpolationMode,
    BitmapPixelFormat, BitmapPropertySet, BitmapTransform, BitmapTypedValue, ColorManagementMode,
    ExifOrientationMode,
};
use windows::Storage::Streams::{
    DataReader, IRandomAccessStreamReference, InMemoryRandomAccessStream,
};

/// Edge of the square we produce, in pixels.
pub const SIZE: u32 = 128;
/// Covers larger than this (in bytes, before decoding) are not worth the memory.
const MAX_SOURCE_BYTES: u64 = 8 * 1024 * 1024;
const JPEG_QUALITY: f64 = 0.82;

/// Where to cut the square and how far to scale, for a `width` x `height` source.
pub(crate) fn square_crop(width: u32, height: u32, size: u32) -> Option<(u32, u32, u32, u32)> {
    if width == 0 || height == 0 || size == 0 {
        return None;
    }
    // Scale so the short side becomes `size`, then take the middle of the long side.
    let short = width.min(height) as u64;
    let scaled_w = ((width as u64 * size as u64 + short / 2) / short).max(size as u64) as u32;
    let scaled_h = ((height as u64 * size as u64 + short / 2) / short).max(size as u64) as u32;
    let x = (scaled_w - size) / 2;
    let y = (scaled_h - size) / 2;
    Some((scaled_w, scaled_h, x, y))
}

/// The JPEG bytes for `reference`, or None when there is no usable picture.
pub fn cover_jpeg(reference: &IRandomAccessStreamReference) -> Option<Vec<u8>> {
    encode(reference).ok().flatten()
}

fn encode(reference: &IRandomAccessStreamReference) -> Result<Option<Vec<u8>>> {
    let source = reference.OpenReadAsync()?.get()?;
    if source.Size()? == 0 || source.Size()? > MAX_SOURCE_BYTES {
        return Ok(None);
    }
    let decoder = BitmapDecoder::CreateAsync(&source)?.get()?;
    let Some((scaled_w, scaled_h, x, y)) = square_crop(
        decoder.OrientedPixelWidth()?,
        decoder.OrientedPixelHeight()?,
        SIZE,
    ) else {
        return Ok(None);
    };

    let transform = BitmapTransform::new()?;
    transform.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
    transform.SetScaledWidth(scaled_w)?;
    transform.SetScaledHeight(scaled_h)?;
    transform.SetBounds(BitmapBounds {
        X: x,
        Y: y,
        Width: SIZE,
        Height: SIZE,
    })?;
    let pixels = decoder
        .GetPixelDataTransformedAsync(
            BitmapPixelFormat::Bgra8,
            BitmapAlphaMode::Ignore,
            &transform,
            ExifOrientationMode::RespectExifOrientation,
            ColorManagementMode::ColorManageToSRgb,
        )?
        .get()?
        .DetachPixelData()?;
    if pixels.len() != (SIZE * SIZE * 4) as usize {
        return Ok(None);
    }

    let target = InMemoryRandomAccessStream::new()?;
    let options = BitmapPropertySet::new()?;
    let quality = BitmapTypedValue::Create(
        &PropertyValue::CreateSingle(JPEG_QUALITY as f32)?,
        windows::Foundation::PropertyType::Single,
    )?;
    options.Insert(&HSTRING::from("ImageQuality"), &quality)?;
    let encoder = BitmapEncoder::CreateWithEncodingOptionsAsync(
        BitmapEncoder::JpegEncoderId()?,
        &target,
        &options,
    )?
    .get()?;
    encoder.SetPixelData(
        BitmapPixelFormat::Bgra8,
        BitmapAlphaMode::Ignore,
        SIZE,
        SIZE,
        96.0,
        96.0,
        &pixels,
    )?;
    encoder.FlushAsync()?.get()?;

    let size = target.Size()? as u32;
    let reader = DataReader::CreateDataReader(&target.GetInputStreamAt(0)?)?;
    reader.LoadAsync(size)?.get()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(Some(bytes))
}

/// Standard base64 (RFC 4648, with padding): small enough not to need a crate.
pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            ALPHABET[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            ALPHABET[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crops_the_middle_square_of_wide_and_tall_covers() {
        assert_eq!(square_crop(300, 300, 128), Some((128, 128, 0, 0)));
        // 16:9 video thumbnail: scaled to 228x128, middle 128 kept.
        assert_eq!(square_crop(1280, 720, 128), Some((228, 128, 50, 0)));
        assert_eq!(square_crop(64, 128, 128), Some((128, 256, 0, 64)));
        // Small icons are scaled up rather than left tiny.
        assert_eq!(square_crop(48, 48, 128), Some((128, 128, 0, 0)));
        assert_eq!(square_crop(0, 10, 128), None);
    }

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64(&[0xff, 0xd8, 0xff]), "/9j/");
    }
}
