/**
 * Karaoke Voice & Stereo Vocal-Cut AudioWorkletProcessor
 * Supports real-time center-channel vocal attenuation (L - R) for local stereo karaoke tracks
 * and optional microphone echo enhancement.
 */
class KaraokeVoiceProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'vocalCut', defaultValue: 0, minValue: 0, maxValue: 1 },
      { name: 'gain', defaultValue: 1, minValue: 0, maxValue: 2 },
    ];
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output || input.length === 0) return true;

    const cutAmt = parameters.vocalCut[0];
    const gain = parameters.gain[0];
    const ch0In = input[0];
    const ch1In = input.length > 1 ? input[1] : input[0];
    const ch0Out = output[0];
    const ch1Out = output.length > 1 ? output[1] : null;

    for (let i = 0; i < ch0In.length; i++) {
      const l = ch0In[i];
      const r = ch1In[i];
      if (cutAmt > 0.01 && input.length > 1) {
        // Phase-cancel center-panned vocal while blending original bass/side energy
        const side = (l - r) * 0.78;
        const outL = (l * (1 - cutAmt) + side * cutAmt) * gain;
        const outR = (r * (1 - cutAmt) - side * cutAmt) * gain;
        ch0Out[i] = outL;
        if (ch1Out) ch1Out[i] = outR;
      } else {
        ch0Out[i] = l * gain;
        if (ch1Out) ch1Out[i] = r * gain;
      }
    }
    return true;
  }
}

registerProcessor('karaoke-voice-processor', KaraokeVoiceProcessor);
