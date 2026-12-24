//! Suggest the closest known name for a typo, or `None` when unsure.

/// Levenshtein distance over characters, iterative and allocation-light.
fn distance(a: &[char], b: &[char]) -> usize {
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    let mut current = vec![0usize; b.len() + 1];

    for (i, ca) in a.iter().enumerate() {
        current[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let cost = if ca == cb { 0 } else { 1 };
            let deletion = previous[j + 1] + 1;
            let insertion = current[j] + 1;
            let substitution = previous[j] + cost;
            current[j + 1] = deletion.min(insertion).min(substitution);
        }
        std::mem::swap(&mut previous, &mut current);
    }

    previous[b.len()]
}

/// Pick the candidate a typo most likely meant.
///
/// Short inputs get a tighter threshold so a one-letter slip is still caught
/// without suggesting something unrelated.
pub fn did_you_mean<'a, I>(input: &str, candidates: I) -> Option<String>
where
    I: IntoIterator<Item = &'a str>,
{
    let limit = if crate::util::utf16_len(input) <= 3 {
        1
    } else {
        2
    };
    let input_chars: Vec<char> = input.chars().collect();
    let mut best: Option<String> = None;
    let mut best_distance = usize::MAX;

    for candidate in candidates {
        if candidate == input {
            return None;
        }
        let candidate_chars: Vec<char> = candidate.chars().collect();
        let d = distance(&input_chars, &candidate_chars);
        if d > limit {
            continue;
        }
        if best.is_none() || d < best_distance {
            best = Some(candidate.to_string());
            best_distance = d;
        } else if d == best_distance {
            if let Some(current) = &best {
                if candidate < current.as_str() {
                    best = Some(candidate.to_string());
                }
            }
        }
    }

    best
}
