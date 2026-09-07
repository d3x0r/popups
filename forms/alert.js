/**
 * @fileoverview Click-anywhere alert popup. Renders an overlay catcher behind
 * the popup so any click dismisses it (unless `noClick` is set).
 */

import { Popup } from "../core/popup.js";
import { suffixed, joinSuffix } from "../core/suffix.js";

/**
 * @typedef {object} AlertFormOptions
 * @property {string}        [suffix]
 * @property {boolean}       [noClick]   Disable dismiss-on-click.
 * @property {() => void}    [onClick]   Custom click handler invoked in addition to dismiss.
 * @property {number}        [timeout]   Milliseconds before dismissal; zero disables it.
 */

export class AlertForm extends Popup {
	MsgDiv = document.createElement( "div" );
	catcher = document.createElement( "dialog" );
	timeout = null;
	defaultTimeout = 6000;

	/**
	 * @param {HTMLElement|Popup} [parent]
	 * @param {AlertFormOptions}  [opts]
	 */
	constructor( parent, opts ) {
		const suffix = joinSuffix( opts?.suffix, "alert" );
		const catcher = document.createElement( "dialog" );
		catcher.classList.add( "alert-catcher" );
		const placer = document.createElement( "div" );
		placer.classList.add( suffixed( "frameContainer", suffix ), "alert-form" );
		const content = document.createElement( "div" );
		content.classList.add( suffixed( "frameContent", suffix ), "alert-content" );
		catcher.appendChild( placer );
		placer.appendChild( content );
		super( null, parent, { from: placer, suffix } );

		this.defaultTimeout = opts?.timeout ?? 6000;
		this.MsgDiv.className = "alert-message alert-content";
		this.MsgDiv.setAttribute( "tabIndex", 0 );
		content.appendChild( this.MsgDiv );
		this.catcher = catcher;

		this.catcher.addEventListener( "click", () => {
			if( !opts?.noClick ) this.hide();
			opts?.onClick?.();
		} );
		( parent?.divContent || parent || document.body ).appendChild( this.catcher );
	}

	remove() {
		super.remove();
		this.catcher.remove();
	}

	/** @param {string} [caption] */
	show( caption, timeout = this.defaultTimeout ) {
		if( "string" === typeof caption ) this.caption = caption;
		clearTimeout( this.timeout );
		this.divFrame.style.display = "";
		if( !this.catcher.open ) this.catcher.showModal();
		super.show();
		this.divFrame.focus();
		this.center();
		if( Number.isFinite( timeout ) && timeout > 0 )
			this.timeout = setTimeout( () => this.hide(), timeout );
	}

	hide() {
		clearTimeout( this.timeout );
		this.timeout = null;
		this.divFrame.style.display = "none";
		if( this.catcher.open ) this.catcher.close();
		this.on( "hide", this );
		this.on( "close", this );
	}

	/** @param {string} val */
	set caption( val ) {
		if( this.MsgDiv ) this.MsgDiv.textContent = val;
	}
}

/** @type {AlertForm|null} */
let alertForm = null;

/**
 * Show the singleton alert with the given message. Creates the AlertForm on
 * first use.
 * @param {string} msg
 * @param {AlertFormOptions|number} [opts] Options, or a timeout in milliseconds.
 * @returns {AlertForm}
 */
export function Alert( msg, opts ) {
	const options = typeof opts === "object" ? opts : undefined;
	if( !alertForm ) alertForm = new AlertForm( null, options );
	alertForm.caption = msg;
	alertForm.show( undefined, typeof opts === "number" ? opts : options?.timeout );
	return alertForm;
}
