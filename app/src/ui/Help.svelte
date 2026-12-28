<script lang="ts">
  // How the app is worked and what its words mean, in the app, so it is there without a network.
  let { onclose }: { onclose: () => void } = $props();

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }

  const START = [
    'Press Import stems and choose one audio file for each instrument or voice. Or press Play the demo.',
    'Open the Stage and drag each sound to where it should be heard.',
    'Set levels on the Console and add effects from the Rack.',
    'Press Render to make your files.',
  ];

  const STEPS: [string, string[]][] = [
    ['Place a sound', [
      'On the Stage, drag a sound round the room.',
      'Press and hold it, or tap it twice, for its menu. Under Place, choose Middle, Front, Left, Back, Top and the rest.',
      'Front is the way the listener faces: straight ahead of the nose.',
      'On a laptop, use the view from the front to raise or lower it, or hold Shift and turn the mouse wheel.',
    ]],
    ['Automate volume', [
      'While playing: open the sound’s menu, press Record moves and volume, press play and move the Volume slider.',
      'Ready fades: in the menu under Move and fade, choose a number of bars, then Fade in, Fade out or Swell. It starts at the playhead.',
      'By drawing: on Session, tap the chosen sound’s name again to open its lane, pick Level, then use Draw.',
    ]],
    ['Automate panning', [
      'While playing: on the Stage press the record dot, then drag the sound. It follows your finger or mouse each time the song plays.',
      'Ready pans: in the menu under Move and fade, choose a number of bars, then a pan such as front to back or a circle.',
      'By drawing: on Session, open the sound’s lane, pick Angle, Height or Distance, then use Draw.',
      'The Read button chooses what moving a control does while the song plays. Read leaves the lane alone, Touch writes while you hold, Latch goes on writing until you stop.',
    ]],
    ['Send to speakers', [
      'Choose a speaker setup with the Space button on the Stage.',
      'In the sound’s menu under Speakers, tap a speaker to add the sound to it, and tap it again to take it off. Set how much with its slider.',
    ]],
    ['Open a master', [
      'Press Import stems and choose one ADM BWF file. Each of its sounds comes back with its position and movement.',
    ]],
    ['Loop a part', [
      'On Session, press Loop part. Drag the two round grips to fit it, and press ✕ Part to clear it.',
    ]],
  ];

  const SPEAKERS: [string, string][] = [
    ['L, R', 'Front left and front right. The ordinary stereo pair.'],
    ['C', 'Centre, straight ahead. Often the lead voice or dialogue.'],
    ['LFE', 'Low frequency effects: the subwoofer channel, for deep bass.'],
    ['Lss, Rss', 'Left and right side surround, beside the listener.'],
    ['Lrs, Rrs', 'Left and right rear surround, behind the listener.'],
    ['Ls, Rs', 'The single pair of surrounds in 5.1 and quad, behind and to the sides.'],
    ['Ltf, Rtf', 'Left and right top front, overhead and ahead.'],
    ['Ltm, Rtm', 'Left and right top middle, directly overhead.'],
    ['Ltr, Rtr', 'Left and right top rear, overhead and behind.'],
    ['Lw, Rw', 'Left and right wide, between the front pair and the sides.'],
    ['HL, HR, HC, HLs, HRs', 'Auro-3D height speakers, above the front and the surrounds. T is the one straight above.'],
    ['7.1.4', 'Seven around you, one subwoofer, four overhead. Other numbers read the same way.'],
  ];

  const TERMS: [string, string][] = [
    ['Stem', 'One recording of one part of a song, such as the drums or a voice.'],
    ['Object', 'A sound that carries its own position, which a renderer plays on whatever speakers there are.'],
    ['Bed', 'A fixed set of speaker channels beside the objects.'],
    ['Binaural', 'A two-channel mix that places sounds around you on headphones.'],
    ['ADM BWF', 'A WAV file that also records where every object is and how it moves. The master for immersive delivery.'],
    ['IAMF', 'An open immersive format. The app writes the 7.1.4 mix into it without loss, or, as IAMF objects, a bed and each sound where it is.'],
    ['Dry, Near, Room, Far', 'How much of the room a sound is heard in, from none to a great deal.'],
    ['Width', 'How broad a sound is, in degrees.'],
    ['LUFS', 'How loud a mix is as the ear judges it, over the whole song.'],
    ['True peak', 'The highest level the signal reaches, even between samples. Delivery limits it to -1 dBTP.'],
    ['Solo, Mute', 'Hear only this sound, or silence it.'],
  ];
</script>

<dialog {@attach open} {onclose} aria-label="How to use">
  <header>
    <h2>How to use Spatial Lab</h2>
    <button onclick={onclose}>Done</button>
  </header>

  <h3>Start here</h3>
  <ol>
    {#each START as step}<li>{step}</li>{/each}
  </ol>
  {#each STEPS as [title, lines]}
    <details>
      <summary>{title}</summary>
      <ul>
        {#each lines as line}<li>{line}</li>{/each}
      </ul>
    </details>
  {/each}

  {#each [['Speaker names', SPEAKERS], ['Words', TERMS]] as const as [title, list]}
    <details>
      <summary>{title}</summary>
      <dl>
        {#each list as [term, meaning]}
          <dt>{term}</dt>
          <dd>{meaning}</dd>
        {/each}
      </dl>
    </details>
  {/each}
</dialog>

<style>
  dialog {
    width: 620px;
    max-height: 390px;
    user-select: text;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    /* Done stays in reach however far down the reading goes. */
    position: sticky;
    top: -12px;
    z-index: 1;
    padding: 4px 0;
    background: var(--panel);
  }
  summary::after {
    content: '+';
    margin-left: auto;
    color: var(--amber);
    font-size: 20px;
  }
  details[open] summary::after {
    content: '−';
  }
  h2 {
    margin: 0;
  }
  summary {
    display: flex;
    align-items: center;
    min-height: 44px;
    font-weight: 700;
    cursor: pointer;
    border-bottom: 1px solid var(--line);
  }
  li {
    margin: 4px 0;
  }
  dl {
    display: grid;
    grid-template-columns: minmax(90px, max-content) 1fr;
    gap: 4px 14px;
  }
  dt {
    color: var(--amber);
    font-weight: 700;
  }
  dd {
    margin: 0;
  }
</style>
