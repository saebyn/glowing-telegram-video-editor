# Local sequence preview fixtures

Storybook serves this directory at `/preview-fixtures/`. It is not part of the
library build or npm package.

The four-second fixtures are generated media, not extracts from a modeled
source. The video is H.264 with five progressively brighter pictures per
second and a keyframe every second; the paired AAC switches between 440 Hz
and 880 Hz at each one-second segment boundary. MPEG-TS presentation
timestamps do not start at zero.

The composition example uses `composition.m3u8` for both sources. Its nine
seconds cover the example's authored source ranges without relying on a
media service.

Regenerate in this directory with FFmpeg:

```sh
ffmpeg -f lavfi -i 'nullsrc=size=64x36:rate=5,geq=lum=24+7*N:cb=128:cr=128' \
  -f lavfi -i 'aevalsrc=0.25*sin(2*PI*t*if(lt(mod(t\,2)\,1)\,440\,880)):s=48000' \
  -t 4 -c:v libx264 -threads 1 -pix_fmt yuv420p -g 5 -bf 0 -sc_threshold 0 \
  -c:a aac -b:a 48k -hls_time 1 -hls_playlist_type vod \
  -hls_segment_filename 'marker-%d.ts' markers.m3u8

ffmpeg -f lavfi -i 'nullsrc=size=64x36:rate=5,geq=lum=24+7*N:cb=128:cr=128' \
  -t 4 -c:v libx264 -threads 1 -pix_fmt yuv420p -g 5 -bf 0 -sc_threshold 0 \
  -hls_time 1 -hls_playlist_type vod -hls_segment_filename 'picture-%d.ts' picture-only.m3u8

ffmpeg -f lavfi -i 'testsrc2=size=96x54:rate=5' \
  -f lavfi -i 'sine=frequency=440:sample_rate=48000' \
  -t 9 -c:v libx264 -threads 1 -pix_fmt yuv420p -crf 26 -g 5 -bf 0 -sc_threshold 0 \
  -c:a aac -b:a 32k -hls_time 9 -hls_playlist_type vod \
  -hls_segment_filename 'composition-%d.ts' composition.m3u8
```

The animated iris uses a half-second VP9 WebM with an alpha channel.
The source starts at an open aperture so the view through it is visible
in a paused preview. Regenerate it here with Node.js and FFmpeg.

```sh
node --input-type=module <<'JS' | ffmpeg -v error -f rawvideo -pix_fmt rgba -s 960x540 -r 60 -i - -vf scale=480:270 -c:v libvpx-vp9 -auto-alt-ref 0 -pix_fmt yuva420p -b:v 0 -crf 23 -g 15 -threads 2 -y iris.webm
for (let frame = 0; frame < 30; frame++) {
  const rgba = Buffer.alloc(960 * 540 * 4)
  const radius = 103 + 224 * (frame / 29) ** 1.6
  for (let y = 0; y < 540; y++) for (let x = 0; x < 960; x++) {
    const dx = Math.abs(x / 2 - 284), dy = Math.abs(y / 2 - 135)
    const d = Math.max(dy, dx * Math.sqrt(3) / 2 + dy / 2) - radius
    if (d < 0) continue
    const color = d < 2 ? 0xfff3d7ff : d < 8 ? 0x5eead4ff : d < 22 ? 0x247d90ed :
      d < 24 ? 0x5eead4ff : d < 49 ? 0x253a60ef : 0x091934ff
    rgba.writeUInt32BE(color, 4 * (960 * y + x))
  }
  process.stdout.write(rgba)
}
JS
```
