//! Which parts of the audio go into the network one after the other, and how
//! what comes out is put together again.

use super::stft::reflect_index;

/// Blocks of one length, spread evenly over the audio.
#[derive(Debug, PartialEq)]
pub struct Plan {
    /// Samples in one block.
    pub block: usize,
    /// Where each block starts. The first ones may start before the audio.
    pub starts: Vec<isize>,
    /// Samples over which a block fades in and out.
    fade: usize,
    /// Around its ends the audio goes on mirrored, or else silent.
    mirrored: bool,
    length: usize,
}

impl Plan {
    /// Blocks that have at least `overlap` samples in common and reach at
    /// least `border` samples out of the audio at its ends. Audio that fits
    /// into one block is put into its middle.
    pub fn new(length: usize, block: usize, overlap: usize, border: usize, mirrored: bool) -> Self {
        let span = length + 2 * border;
        let starts = if span <= block {
            vec![-(((block - length) / 2) as isize)]
        } else {
            let last = (span - overlap).div_ceil(block - overlap) - 1;
            let way = span - block;
            (0..=last)
                .map(|i| (way * i / last) as isize - border as isize)
                .collect()
        };
        Self {
            block,
            starts,
            fade: overlap,
            mirrored,
            length,
        }
    }

    /// Seconds of audio in one block.
    pub fn seconds(&self) -> f64 {
        self.block as f64 / super::RATE as f64
    }

    /// The block that begins at `start`.
    pub fn cut(&self, audio: &[f32], start: isize) -> Vec<f32> {
        (start..start + self.block as isize)
            .map(|i| match usize::try_from(i) {
                Ok(i) if i < audio.len() => audio[i],
                _ if self.mirrored => audio[reflect_index(i, audio.len())],
                _ => 0.0,
            })
            .collect()
    }

    /// How much the sample at `i` of a block counts.
    fn weight(&self, i: usize) -> f32 {
        let from_edge = (i + 1).min(self.block - i);
        (from_edge as f32 / self.fade as f32).min(1.0)
    }
}

/// Puts the blocks together, each faded into the next.
pub struct Sum<'a> {
    plan: &'a Plan,
    channels: [Vec<f32>; 2],
    weight: Vec<f32>,
}

impl<'a> Sum<'a> {
    pub fn new(plan: &'a Plan) -> Self {
        Self {
            plan,
            channels: [(); 2].map(|()| vec![0.0; plan.length]),
            weight: vec![0.0; plan.length],
        }
    }

    pub fn add(&mut self, start: isize, block: &[Vec<f32>; 2]) {
        // The part of the block that lies inside the audio.
        let from = start.min(0).unsigned_abs();
        let at = start.max(0) as usize;
        let count = (self.plan.block - from).min(self.plan.length - at);
        for i in 0..count {
            let w = self.plan.weight(from + i);
            self.channels[0][at + i] += block[0][from + i] * w;
            self.channels[1][at + i] += block[1][from + i] * w;
            self.weight[at + i] += w;
        }
    }

    pub fn finish(mut self) -> [Vec<f32>; 2] {
        for channel in &mut self.channels {
            for (sample, w) in channel.iter_mut().zip(&self.weight) {
                *sample /= w;
            }
        }
        self.channels
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_goes_in_comes_out_again() {
        for length in [1, 7, 79, 80, 81, 100, 101, 240, 1_003] {
            let audio: Vec<f32> = (0..length).map(|i| i as f32 + 1.0).collect();
            for (overlap, border, mirrored) in [(25, 0, false), (20, 10, true)] {
                let plan = Plan::new(length, 100, overlap, border, mirrored);
                let mut sum = Sum::new(&plan);
                for &start in &plan.starts {
                    let block = plan.cut(&audio, start);
                    assert_eq!(block.len(), 100);
                    sum.add(start, &[block.clone(), block]);
                }
                let [left, right] = sum.finish();
                assert_eq!(left.len(), length);
                let worst = left.iter().zip(&audio).map(|(a, b)| (a - b).abs() / b);
                assert!(worst.fold(0.0, f32::max) < 1e-5, "{length} {overlap}");
                assert_eq!(left, right);
            }
        }
    }

    #[test]
    fn blocks_keep_the_overlap_and_reach_over_both_ends() {
        let plan = Plan::new(1_000, 100, 25, 10, true);
        assert_eq!(plan.starts[0], -10);
        assert_eq!(*plan.starts.last().unwrap(), 1_010 - 100);
        assert!(plan.starts.windows(2).all(|pair| pair[1] - pair[0] <= 75));
    }

    #[test]
    fn a_clip_sits_in_the_middle_of_its_block() {
        let silent = Plan::new(4, 10, 2, 0, false);
        assert_eq!(silent.starts, [-3]);
        let block = silent.cut(&[1.0, 2.0, 3.0, 4.0], -3);
        assert_eq!(block, [0.0, 0.0, 0.0, 1.0, 2.0, 3.0, 4.0, 0.0, 0.0, 0.0]);
        let mirrored = Plan::new(4, 10, 2, 0, true);
        let block = mirrored.cut(&[1.0, 2.0, 3.0, 4.0], -3);
        assert_eq!(block, [4.0, 3.0, 2.0, 1.0, 2.0, 3.0, 4.0, 3.0, 2.0, 1.0]);
    }
}
