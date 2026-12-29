<p align="center"><img src="public/icon.svg" width="96" alt="Ryder Control Center"></p>

# Ryder Control Center

I built my own IDE over a weekend, and its first bug report came from my eyes.

Small local app for running many Claude Code sessions at once: sessions in groups, plan usage, conversations, files, search, terminals, and a Windows notification when Claude needs me. I started it on 5 December 2026. Before the month was over it had inspired [Lattice](https://github.com/Project-Graphite/lattice), I moved there and deleted this one from my PC, so this repo is only here for the story.

![Ryder Control Center in its last version: sessions on the left, a conversation in the middle and six teddy bears along the bottom](images/ryder.png)

## Why I built it

I wanted an IDE that works how I work, and something I use all day to practise product thinking on. I was building it and I was its only user, so going from "this bothers me" to "it is changed" took seconds, usually by asking Claude to change it while it was running.

## Why it's called Ryder

My nephew loves Paw Patrol, so all of this is really his fault. Ryder is a boy who sends his pups out on missions, and running many agents feels a lot like that, you dispatch each one to its own job. So my app became Ryder, and every open session got its own pup.

## Best thing in it

Tabs wrap! VS Code gives you one line of tabs to scroll sideways through, unless you go and turn on a setting for it (`workbench.editor.wrapTabs`). In Ryder they just flow onto more rows, so every session I have open stays in front of me:

![Fourteen session tabs in Ryder, wrapped onto four rows](images/tabs-ryder.png)

Small feature, but I believe it's the most important one that made it into Lattice. Same fourteen sessions there:

![The same fourteen session tabs in Lattice, on two rows](images/tabs-lattice.png)

## How it was built

Entirely vibe coded. I prompted, Claude wrote it, and I made very few decisions about how. One of them was JavaScript over Rust, because I wanted to update stuff quickly and Rust would have eaten more tokens just to get things running.

I also skipped tmux. Giving each session its own tmux would have been an interesting way to separate them from the app, but I didn't do that, so restarting the server closed every terminal inside it. It was a very minimal thing to get started with, so please don't take this code as advice on architecture 😂

## What it taught me

**If you are married, your wife can reach your theme's core.** My wife saw my pups two days after they moved in and asked me to turn them into teddy bears. They [are teddy bears now](https://github.com/elsheraey/ryder-control-center/commit/44a1b11). YOU CAN'T SAY NO 😂

Before:

![Six pups walking along the bottom of the window](images/pups.gif)

After:

![Six teddy bears waddling along the bottom of the window](images/bears.gif)

**Your eyes are a stakeholder.** I asked for "darker" twice and it got worse both times. I actually wanted "more comfortable", so now I try to ask for what I want and not how to get there.

| One that hurt | One that I could look at all day |
| --- | --- |
| ![The first dark theme: near-black background, bright white text, a red button and yellow trim](images/colors-before.png) | ![The softer theme: lifted navy background, off-white text, a calm blue button and soft amber](images/colors-after.png) |

**Check what your clever feature costs.** Ryder was starting Claude about 480 times a day, just to show me one number that stays good for an hour.

More about my wife and my eyes in [LESSONS.md](LESSONS.md).

## Ryder came first, then Lattice

Amr saw me building my own toy, liked that idea, and it inspired him to create [Lattice](https://github.com/Project-Graphite/lattice). So you can see Ryder as a precursor to it. Lattice is part of his [Project Graphite](https://project-graphite.com), and I'm now a founding advisor there.

I also use Lattice now instead of Ryder.

| Ryder | Lattice |
| --- | --- |
| <img src="images/ryder.png" width="400" alt="A conversation in Ryder"> | <img src="images/lattice.png" width="400" alt="A conversation in Lattice"> |

It even has a round table where agents sit as little characters and raise a hand when they need you, so I feel at home:

![The Lattice round table: agents as little characters in armchairs and at a bar, one of them raising a hand](images/lattice-round-table.png)

Ryder would have been much better if I kept building on top of it, but all I wanted was already in Lattice, so I just moved. My toy got replaced by one it inspired, and I can't think of a better way for a toy to retire.

## Build your own toys

Build something small that fits only you, even if something better exists or will exist next month. And when that better thing shows up, be willing to put yours down.

It's also just fun. I once added butterflies over the tabs only to show someone how fun it is to make your own custom stuff, and 13 minutes later they were gone xD

![Small colorful butterflies fluttering over the session tabs](images/butterflies.gif)

I'd also advise you to try [Herdr](https://herdr.dev). I was going to get to it, but I wanted to make my own minimal and simple thing first, before moving on to things built by others.

Just don't become that grandpa who starts every sentence with "back in my era". My era of building my own IDE lasted less than a month, and I'd happily do it again. What would you build if you were the only user?

<sub>Ryder's pictures are from running its old commits again with made-up sessions, and Lattice's tabs are from Lattice 1.9.1 with those same sessions. Other Lattice pictures come from [its repo](https://github.com/Project-Graphite/lattice) (MIT, Project Graphite contributors). Not affiliated with Anthropic or Paw Patrol.</sub>
