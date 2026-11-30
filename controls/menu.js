/**
 * @fileoverview Popover-API-backed popup menu. Replaces the legacy
 * mouseCatcher z-index hack: each menu container is a `<div popover="...">`
 * in the browser's top layer.  Dismissal (press outside, ESC) is our own; see
 * the note where the popover attribute is set.
 *
 * Submenus are DOM-nested inside their parent's container (even though
 * visually positioned elsewhere via fixed positioning). The popover stack
 * treats a child popover as belonging to its DOM-ancestor popover, so opening
 * a submenu does not close its parent — and clicking outside dismisses the
 * whole chain at once.
 *
 * Requires Popover API support (Chrome/Edge 114+, Firefox 125+, Safari 17+).
 *
 * Standalone factory: `popups.createMenu({...})`. Not registered as a
 * makeXxx control since menus aren't form-bound.
 */

import { suffixed } from "../core/suffix.js";

/* Gap between a parent menu and its submenu, and how far the submenu is lifted
   so the hovered item lines up with the submenu's first row. */
const SUB_GAP = 2;
const SUB_LIFT = 10;
/* Hover dwell before a submenu opens.  Without it, sweeping down a column of
   items strobes their submenus open and shut on the way past. */
const SUB_DELAY = 250;
/* Breathing room kept between a menu and the edge of the window. */
const EDGE = 4;

/**
 * Fold a just-shown menu back inside the window.
 *
 * Only submenus used to do this, and only after the fact, so a root menu
 * opened by a right-click near the bottom of the window ran off the bottom
 * with no way to reach the items below the fold -- and a menu TALLER than the
 * window (the editor's create-control tree is one) could not be made to fit by
 * moving it at all.  Hence two different answers:
 *
 *   too tall  -> cap it at the window and let it scroll itself
 *   off-screen -> slide it back, or for the horizontal, flip it to the other
 *                 side of what it was opened against
 *
 * Flipping is right for the horizontal and wrong for the vertical: a menu
 * opened at the pointer reads as hanging from it, and sliding keeps that,
 * while a horizontal slide would lay the menu over the parent it came from.
 *
 * @param {HTMLElement} container
 * @param {number} x  where it was asked to open
 * @param {number} y
 * @param {{flipAt?:number}} [opts]  x to right-align against when flipping;
 *        a submenu passes its parent's left edge, so it opens to the left of
 *        the parent rather than on top of it.
 */
function fitInWindow( container, x, y, opts ) {
	const vw = window.innerWidth, vh = window.innerHeight;

	// Measure unconstrained: a previous open may have left a cap on it.
	container.style.maxHeight = "";
	container.style.overflowY = "";

	/*
	 * The cap has to include the menu's own padding and border or the box
	 * ends up taller than the cap by exactly those -- which is what puts the
	 * last item back under the edge of the window.
	 */
	container.style.boxSizing = "border-box";

	const room = vh - 2 * EDGE;
	let h = container.getBoundingClientRect().height;
	if( h > room ) {
		container.style.maxHeight = room + "px";
		container.style.overflowY = "auto";
		container.style.top = EDGE + "px";
		h = room;
	} else if( y + h > vh - EDGE ) {
		container.style.top = Math.max( EDGE, vh - EDGE - h ) + "px";
	}

	const w = container.getBoundingClientRect().width;
	if( x + w > vw - EDGE ) {
		const flip = ( opts && typeof opts.flipAt === "number" ? opts.flipAt : x ) - w;
		container.style.left =
			Math.max( EDGE, flip >= EDGE ? flip : vw - EDGE - w ) + "px";
	}
}

/**
 * @typedef {object} PopupMenuOptions
 * @property {string}  [suffix]
 * @property {boolean} [keepOpen]  Use `popover="manual"` — no light-dismiss.
 *                                 Caller must invoke hide() explicitly.
 */

/**
 * @typedef {object} PopupMenu
 * @property {HTMLElement}                                    container
 * @property {(text:string, cb:()=>void)=>void}               addItem
 * @property {(text:string)=>PopupMenu}                       addMenu     Add a submenu (hover to open).
 * @property {() => void}                                     separate    Insert a separator.
 * @property {(x:number, y:number, cb?:(arg:any)=>void, opts?:{flipAt?:number})=>void} show
 * @property {(all?:boolean)=>void}                            hide        If `all`, cascade-close up to root.
 * @property {() => void}                                      reset       Clear all entries.
 */

/**
 * @param {PopupMenuOptions} [opts]
 * @returns {PopupMenu}
 */
export function createPopupMenu( opts ) {
	const suffix = opts?.suffix || '';
	const keepOpen = opts?.keepOpen || false;

	const container = document.createElement( "div" );
	container.className = suffixed( "popup-menu", suffix );
	/*
	 * Always "manual": the top layer is what we want from the Popover API, its
	 * light-dismiss is not.  Native light-dismiss fires on pointerUP when the
	 * press and the release both landed outside the popover -- and a menu
	 * raised from `contextmenu` on a Mac opens on the press, so the release of
	 * that same press (delivered to whatever captured the pointer) closed the
	 * menu the moment the button came up.  Safari showed it; any browser
	 * whose contextmenu precedes the release can.  watchOutside() below
	 * dismisses on a NEW press outside instead, which the opening gesture can
	 * never be.
	 */
	container.setAttribute( "popover", "manual" );
	// Positioned in JS via show(x,y); fixed so it floats wherever placed.
	container.style.position = "fixed";

	// Suppress right-click default menu on the popup itself.
	container.addEventListener( "contextmenu", ( evt ) => {
		evt.preventDefault();
		evt.stopPropagation();
	} );

	// Detached at first; show() puts it in the DOM. For root menus that's body,
	// for submenus that's the parent's container (set by addMenu below).
	document.body.appendChild( container );

	const menu = /** @type {PopupMenu & { parent: PopupMenu|null, subOpen: PopupMenu|null, items: PopupMenu[], cb: any, keepOpen: boolean, suffix: string }} */ ( {
		container,
		items: [],
		keepOpen,
		parent: null,
		subOpen: null,
		pending: 0,
		suffix,
		cb: null,

		/** Drop a submenu that was scheduled but has not opened yet. */
		cancelPending() {
			if( menu.pending ) { clearTimeout( menu.pending ); menu.pending = 0; }
		},

		separate() {
			const sep = document.createElement( "HR" );
			sep.className = suffixed( "popup-item-sep", suffix );
			container.appendChild( sep );
		},

		addItem( text, cb ) {
			const item = document.createElement( "A" );
			item.textContent = text;
			item.className = suffixed( "popup-item", suffix );
			container.appendChild( item );
			container.appendChild( document.createElement( "BR" ) );

			item.addEventListener( "click", () => {
				cb();
				if( !menu.keepOpen ) menu.hide( true );
			} );
			// Hovering another item closes any open submenu, and abandons one
			// that was only scheduled.
			item.addEventListener( "mouseover", () => {
				menu.cancelPending();
				if( menu.subOpen ) {
					menu.subOpen.hide();
					menu.subOpen = null;
				}
			} );
		},

		addMenu( text ) {
			const item = document.createElement( "A" );
			item.className = suffixed( "popup-item-menu", suffix );
			item.textContent = text;
			container.appendChild( item );
			container.appendChild( document.createElement( "BR" ) );

			const sub = createPopupMenu( { suffix } );
			sub.parent = menu;
			menu.items.push( sub );
			// Reparent into ours so the popover stack treats it as nested.
			container.appendChild( sub.container );

			/*
			 * Position from the PARENT's edge, not the pointer.
			 *
			 * The pointer has to be inside the item for this to fire at all, so
			 * evt.clientX is always within the parent -- opening at clientX+25
			 * put the submenu on top of its own parent, by an amount that
			 * depended on where the pointer happened to cross in (measured: 123px
			 * of overlap entering at the left edge, 0 entering at the right).
			 * At the third level it is always the bad case, because you arrive
			 * having moved rightward into the second menu from its left side.
			 *
			 * The vertical was already item-relative, which is why it always
			 * looked right.  So the pointer is not needed here at all.
			 */
			const open = () => {
				const pr = container.getBoundingClientRect();
				const ir = item.getBoundingClientRect();
				// Folding back inside the window is show()'s job now; what
				// only a submenu knows is which edge to flip against.
				sub.show( pr.right + SUB_GAP, ir.top - SUB_LIFT, menu.cb,
				          { flipAt: pr.left - SUB_GAP } );

				menu.pending = 0;
				menu.subOpen = sub;
			};

			item.addEventListener( "mouseover", () => {
				menu.cancelPending();
				if( menu.subOpen === sub ) return;          // already showing
				if( menu.subOpen ) {
					menu.subOpen.hide();
					menu.subOpen = null;
				}
				menu.pending = setTimeout( open, SUB_DELAY );
			} );
			// Leaving before the dwell elapses abandons the open; once shown,
			// light-dismiss handles outside clicks, hovering a sibling closes us
			// via the addItem handler above, and ESC dismisses the whole chain.
			item.addEventListener( "mouseout", () => menu.cancelPending() );
			return sub;
		},

		show( x, y, cb, opts ) {
			if( menu.parent ) menu.parent.subOpen = menu;
			menu.cb = cb;
			container.style.left = x + "px";
			container.style.top = y + "px";
			if( !container.matches( ":popover-open" ) ) {
				container.showPopover();
			}
			if( !menu.parent && !keepOpen ) watchOutside( true );
			// After showPopover: a hidden popover has no box to measure.
			fitInWindow( container, x, y, opts );
		},

		hide( all ) {
			menu.cancelPending();
			// Cascade DOWN to subOpen without forwarding the `all` flag — that
			// flag is for cascading UP and would otherwise bounce back through
			// our parent and trigger infinite recursion.
			if( menu.subOpen ) {
				menu.subOpen.hide();
				menu.subOpen = null;
			}
			if( container.matches( ":popover-open" ) ) {
				container.hidePopover();
			}
			if( !menu.parent ) watchOutside( false );
			if( all && menu.parent ) menu.parent.hide( all );
		},

		reset() {
			menu.hide( true );
			while( container.firstChild ) container.firstChild.remove();
			menu.items.length = 0;
			menu.subOpen = null;
		},
	} );

	/*
	 * Dismissal for a root menu: a press that starts outside it, or Escape.
	 * Submenus are DOM-nested in their parent's container, so one contains()
	 * on the root covers the whole chain.  Capture phase, so a control that
	 * stops propagation cannot keep the menu up; the press itself still goes
	 * through to whatever was under it, as native light-dismiss allowed.
	 */
	let watching = false;
	const onOutsideDown = ( evt ) => {
		if( !container.contains( /** @type {Node} */ ( evt.target ) ) ) menu.hide();
	};
	const onEscape = ( evt ) => {
		if( evt.key === "Escape" ) menu.hide();
	};
	function watchOutside( on ) {
		if( on === watching ) return;
		watching = on;
		const how = on ? "addEventListener" : "removeEventListener";
		document[ how ]( "pointerdown", onOutsideDown, true );
		document[ how ]( "keydown", onEscape, true );
	}

	/*
	 * Scrolling a capped menu slides its items out from under any submenu that
	 * is open -- the submenu is fixed to the window, the item it belongs to is
	 * not -- so close it and let the hover open it again where it now is.
	 */
	container.addEventListener( "scroll", () => {
		menu.cancelPending();
		if( menu.subOpen ) {
			menu.subOpen.hide();
			menu.subOpen = null;
		}
	} );

	return menu;
}
