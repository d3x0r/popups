/**
 * @fileoverview Common base for DOM-backed controls.
 *
 * Controls expose their outer element as `el`.  The shared tooltip property
 * keeps one tooltip node per control, supports later updates, and removes the
 * tooltip entirely when assigned an empty value.
 */

import { Events } from "./events.js";

export class Control extends Events {
	#tooltipElement = null;
	#tooltip = "";

	/** Override when a control's hover target is not its public `el`. */
	get tooltipTarget() { return this.el; }

	get tooltip() { return this.#tooltip; }
	set tooltip( val ) {
		const target = this.tooltipTarget;
		const text = val == null ? "" : String( val );
		this.#tooltip = text;
		if( !target ) return;

		if( !text ) {
			if( this.#tooltipElement ) this.#tooltipElement.remove();
			this.#tooltipElement = null;
			target.classList.remove( "has-tooltip" );
			return;
		}

		if( !this.#tooltipElement ) {
			this.#tooltipElement = document.createElement( "span" );
			this.#tooltipElement.className = "tooltip-text";
		}
		this.#tooltipElement.textContent = text;
		if( this.#tooltipElement.parentNode !== target )
			target.appendChild( this.#tooltipElement );
		target.classList.add( "has-tooltip" );
	}
}
